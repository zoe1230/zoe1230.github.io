"""Create an immutable, smaller display release without changing source assets.

Selection IDs are reviewed explicitly; no brightness heuristic labels day/night.
Only standard-library Python is required. Does not upload, commit, or publish.
"""
import argparse
import copy
import json
import pathlib
import re
import shutil


def curate(source, selection_path, site, output, release):
    source, site, output = source.resolve(), site.resolve(), output.resolve()
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}', release):
        raise ValueError('Invalid release name')
    if output == source or output.is_relative_to(source) or output.is_relative_to(site):
        raise ValueError('Use a separate resource directory outside the original release and site')
    if output.exists():
        raise ValueError('Output already exists; use a new immutable release directory')
    original = json.loads((source / 'catalog.json').read_text(encoding='utf8'))
    source_manifest = json.loads((source / 'release-manifest.json').read_text(encoding='utf8'))
    selection = json.loads(selection_path.read_text(encoding='utf8'))
    if original['release'] != selection['sourceRelease'] or source_manifest['release'] != original['release']:
        raise ValueError('Source release and selection differ')
    captures = {c['id']: c for c in original['captures']}
    selected = selection['captures']
    if len(set(selected)) != len(selected) or any(i not in captures for i in selected):
        raise ValueError('Duplicate or unknown capture ID')
    records = [copy.deepcopy(captures[i]) for i in selected]
    if {c['scene'] for c in records} != {s['id'] for s in original['scenes']}:
        raise ValueError('Every original scene must retain a representative')
    conditions = selection.get('conditions', {})
    protected = {c['id'] for c in original['captures'] if c['snow']} | set(selection.get('protected', []))
    if not protected.issubset(selected):
        raise ValueError('Snow or explicitly protected condition was omitted')
    for scene in original['scenes']:
        regular = [c for c in records if c['scene'] == scene['id'] and c['id'] not in protected]
        if len(regular) > 2:
            raise ValueError('More than two regular captures in ' + scene['id'])
    known = {f['path']: f['bytes'] for f in source_manifest['files']}
    files = []
    for c in records:
        if c['id'] in conditions:
            c['condition'] = conditions[c['id']]
        elif c['snow']:
            c['condition'] = '雪天'
        for view in c['views'].values():
            for field in ('image', 'depth', 'preview', 'cloud'):
                relative = view[field]
                path = (source / relative).resolve()
                if not path.is_relative_to(source) or not path.is_file() or path.stat().st_size != known.get(relative):
                    raise ValueError('Invalid source resource: ' + relative)
                files.append({'path': relative, 'bytes': known[relative]})
    result = copy.deepcopy(original)
    result.update(release=release, captures=records)
    result['selection'] = {'sourceRelease': original['release'], 'sourceCaptures': len(original['captures']),
                           'regularLimitPerScene': 2, 'protected': sorted(protected)}
    output.mkdir(parents=True)
    for file in files:
        dest = output / file['path']
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source / file['path'], dest)
    text = json.dumps(result, ensure_ascii=False, indent=2) + '\n'
    (output / 'catalog.json').write_text(text, encoding='utf8')
    manifest = {'schemaVersion': 1, 'release': release, 'captures': len(records),
                'views': sum(len(c['views']) for c in records), 'bytes': sum(f['bytes'] for f in files), 'files': files}
    (output / 'release-manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf8')
    config = json.loads((site / 'config.json').read_text(encoding='utf-8-sig'))
    config.update(release=release, assetBaseUrl='')
    if config['defaultCapture'] not in selected:
        config['defaultCapture'] = selected[0]
    (site / 'catalog.json').write_text(text, encoding='utf8')
    (site / 'config.json').write_text(json.dumps(config, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps({k: v for k, v in manifest.items() if k != 'files'}, ensure_ascii=False))


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source-release', type=pathlib.Path, required=True)
    p.add_argument('--selection', type=pathlib.Path, required=True)
    p.add_argument('--site', type=pathlib.Path, required=True)
    p.add_argument('--output', type=pathlib.Path, required=True)
    p.add_argument('--release', required=True)
    a = p.parse_args()
    curate(a.source_release, a.selection, a.site, a.output, a.release)
