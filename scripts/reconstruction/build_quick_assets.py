"""Build small first-view assets. Never modify the immutable OSS release."""
import argparse
import concurrent.futures
import gzip
import hashlib
import json
import pathlib
import re
import shutil
import subprocess
import struct

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('--assets', type=pathlib.Path, required=True)
p.add_argument('--site', type=pathlib.Path, default=pathlib.Path('public/reconstruction'))
p.add_argument('--ffmpeg', default=shutil.which('ffmpeg'))
a = p.parse_args()
if not a.ffmpeg:
    p.error('ffmpeg with libwebp is required')
catalog = json.loads((a.site / 'catalog.json').read_text(encoding='utf8'))
manifest = json.loads((a.assets / 'release-manifest.json').read_text(encoding='utf8'))
if catalog['release'] != manifest['release']:
    p.error('Release mismatch')
sources = {f['path']: f for f in manifest['files']}
out = a.site / 'quick/v1'
out.mkdir(parents=True, exist_ok=True)


def build(item):
    capture, lens, view = item
    if not re.fullmatch(r'[A-Za-z0-9_-]+', capture) or lens not in ['wide', 'tele']:
        raise ValueError('Invalid view identifier')
    for field in ['image', 'preview']:
        path = (a.assets / view[field]).resolve()
        if not path.is_relative_to(a.assets.resolve()):
            raise ValueError('Source path outside release')
        if hashlib.sha256(path.read_bytes()).hexdigest() != sources[view[field]]['sha256']:
            raise ValueError('Source checksum mismatch: ' + view[field])
    stem = capture + '-' + lens
    source_header = (a.assets / view['image']).read_bytes()[:24]
    if source_header[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('Expected PNG source')
    width, height = struct.unpack('>II', source_header[16:24])
    image = out / (stem + '.webp')
    subprocess.run([a.ffmpeg, '-hide_banner', '-loglevel', 'error', '-y',
                    '-i', str(a.assets / view['image']), '-map_metadata', '-1',
                    '-frames:v', '1', '-c:v', 'libwebp', '-quality', '84',
                    '-compression_level', '6', str(image)], check=True)
    raw = gzip.decompress((a.assets / view['preview']).read_bytes())
    end = raw.index(b'end_header\n') + len(b'end_header\n')
    header = raw[:end]
    count = int(re.search(rb'element vertex (\d+)', header)[1])
    if len(raw) != end + count * 15:
        raise ValueError('Unexpected PLY layout')
    target = min(count, 12000)
    selected = [min(count - 1, int((i + .5) * count / target)) for i in range(target)]
    header = re.sub(rb'element vertex \d+', b'element vertex ' + str(target).encode(), header)
    # Keep original float coordinates and RGB bytes; only sample existing points.
    cloud = out / (stem + '.bin')
    cloud.write_bytes(header + b''.join(raw[end + i*15:end + (i+1)*15] for i in selected))
    return {'id': capture, 'lens': lens, 'points': target, 'width': width, 'height': height,
            'imageBytes': image.stat().st_size, 'cloudBytes': cloud.stat().st_size,
            'originalImageBytes': sources[view['image']]['bytes'],
            'originalPreviewBytes': sources[view['preview']]['bytes']}


jobs = [(c['id'], lens, view) for c in catalog['captures'] for lens, view in c['views'].items()]
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    results = list(pool.map(build, jobs))
report = {'release': catalog['release'], 'version': 1, 'views': results}
(out / 'manifest.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
before = sum(v['originalImageBytes'] + v['originalPreviewBytes'] for v in results)
after = sum(v['imageBytes'] + v['cloudBytes'] for v in results)
print(json.dumps({'views': len(results), 'beforeBytes': before, 'afterBytes': after,
                  'reductionPercent': round((1 - after / before) * 100, 1)}))
