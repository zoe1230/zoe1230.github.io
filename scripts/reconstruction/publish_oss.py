"""Upload an immutable release with an already-configured official ossutil.
Dry-run by default. No credentials are stored in site files or command arguments.
"""
import argparse,hashlib,json,pathlib,re,subprocess,urllib.request,urllib.parse,urllib.error
import xml.etree.ElementTree as ET

def open_public(request):
    try:
        return urllib.request.urlopen(request,timeout=30)
    except urllib.error.HTTPError as error:
        detail=''
        try:
            root=ET.fromstring(error.read())
            detail=' | '.join(filter(None,[root.findtext('Code'),root.findtext('Message'),root.findtext('EC')]))
        except (ET.ParseError,OSError):
            pass
        raise RuntimeError(f'OSS HTTP {error.code}: {request.full_url}\n{detail}\nResponse EC: {error.headers.get("x-oss-ec", "unknown")}') from None
    except urllib.error.URLError as error:
        raise RuntimeError(f'Network connection failed before verification: {request.full_url}\n{error.reason}') from None
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--release-dir',type=pathlib.Path,required=True);p.add_argument('--site',type=pathlib.Path,required=True);p.add_argument('--bucket',required=True);p.add_argument('--region',required=True,help='e.g. cn-hangzhou');p.add_argument('--public-origin',required=True,help='HTTPS origin of the bucket or CDN, without a path');p.add_argument('--prefix',default='reconstruction/releases');p.add_argument('--ossutil',default='ossutil');p.add_argument('--upload',action='store_true');p.add_argument('--activate',action='store_true')
p.add_argument('--verify-only',action='store_true',help='Verify files uploaded via the OSS console, without ossutil')
p.add_argument('--direct-network',action='store_true',help='Verify HTTPS directly without inheriting proxy environment variables')
a=p.parse_args()
if a.upload and a.verify_only:p.error('Choose --upload or --verify-only, not both')
if a.direct_network:urllib.request.install_opener(urllib.request.build_opener(urllib.request.ProxyHandler({})))
if not re.fullmatch(r'[a-z0-9][a-z0-9-]{1,61}[a-z0-9]',a.bucket):p.error('Invalid bucket')
if not re.fullmatch(r'[a-z0-9-]+',a.region):p.error('Invalid region')
if not re.fullmatch(r'[A-Za-z0-9/_-]+',a.prefix) or '..' in a.prefix:p.error('Invalid prefix')
u=urllib.parse.urlsplit(a.public_origin)
if u.scheme!='https' or not u.netloc or u.username or u.password or u.path not in ['','/'] or u.query or u.fragment:p.error('Public origin must be an HTTPS origin')
m=json.loads((a.release_dir/'release-manifest.json').read_text(encoding='utf8'));release=m['release']
if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}',release):p.error('Invalid release')
cat=json.loads((a.site/'catalog.json').read_text(encoding='utf8'))
if cat['release']!=release:p.error('Site catalog and asset release differ')
if any('label' in scene for scene in cat['scenes']):p.error('Remove private source labels from the public catalog before publication')
if json.loads((a.release_dir/'catalog.json').read_text(encoding='utf-8'))!=cat:p.error('Local release catalog differs from site catalog')
published_paths={v[key] for c in cat['captures'] for v in c['views'].values() for key in ['image','depth','preview','cloud']}
allowed={'catalog.json','release-manifest.json'}
for f in m['files']:
    if f['path'] not in published_paths or not re.fullmatch(r'[A-Za-z0-9_./-]+',f['path']):p.error('Unexpected asset path: '+f['path'])
    if f['path'] in allowed:p.error('Duplicate asset path')
    allowed.add(f['path'])
    path=(a.release_dir/f['path']).resolve()
    if not path.is_relative_to(a.release_dir.resolve()) or not path.is_file() or path.stat().st_size!=f['bytes']:p.error('Missing or changed release asset: '+f['path'])
    with path.open('rb') as stream:
        if hashlib.file_digest(stream,'sha256').hexdigest()!=f['sha256']:p.error('Asset checksum mismatch: '+f['path'])
if allowed-{'catalog.json','release-manifest.json'}!=published_paths:p.error('Manifest does not cover all catalog assets')
actual={f.relative_to(a.release_dir).as_posix() for f in a.release_dir.rglob('*') if f.is_file()}
if actual!=allowed:p.error('Unexpected files in upload directory: '+str(sorted(actual-allowed)))
if any(f.is_symlink() or f.is_junction() for f in a.release_dir.rglob('*')):p.error('Upload directory must not contain links')
key=a.prefix.strip('/')+'/'+release;destination='oss://'+a.bucket+'/'+key+'/'
base=a.public_origin.rstrip('/')+'/'+key+'/'
command=[a.ossutil,'cp','./',destination,'-r','--ignore-existing','--region',a.region,'-e','https://oss-'+a.region+'.aliyuncs.com','--cache-control','public,max-age=31536000,immutable']
print('Upload target:',destination);print('Assets:',len(m['files']),'bytes:',m['bytes']);print('Command:',subprocess.list2cmdline(command))
if a.activate and not (a.upload or a.verify_only):p.error('--activate requires --upload or --verify-only; public accessibility must be verified first')
if a.upload:
    subprocess.run(command,check=True,cwd=a.release_dir.resolve())
if a.upload or a.verify_only:
    # Include Referer so verification also works with the recommended hotlink protection.
    samples=[]
    for suffix in ['image.png','image.jpg','depth.png','preview.ply.gz','cloud.ply']:
        entries=[f for f in m['files'] if f['path'].endswith(suffix)]
        samples.extend(entries[::max(1,len(entries)//5)])
    headers={'Origin':'https://zoe1230.github.io','Referer':'https://zoe1230.github.io/'}
    for f in samples:
        request=urllib.request.Request(base+f['path'],method='HEAD',headers=headers)
        with open_public(request) as response:
            if response.status!=200 or response.headers.get('Access-Control-Allow-Origin') not in ['*','https://zoe1230.github.io']:raise RuntimeError(f'Public read/CORS verification failed: {request.full_url}; HTTP={response.status}, Access-Control-Allow-Origin={response.headers.get("Access-Control-Allow-Origin")}')
            if int(response.headers.get('Content-Length','-1'))!=f['bytes']:raise RuntimeError(f'Remote size mismatch: {request.full_url}; expected={f["bytes"]}, actual={response.headers.get("Content-Length")}')
            if f['path'].endswith('.gz') and response.headers.get('Content-Encoding'):raise RuntimeError('preview.ply.gz must be an opaque gzip file, without Content-Encoding')
    with open_public(urllib.request.Request(base+'catalog.json',headers=headers)) as response:
        remote=json.load(response)
    if remote!=cat:raise RuntimeError('Remote catalog differs from local catalog')
    with open_public(urllib.request.Request(base+'release-manifest.json',headers=headers)) as response:
        if json.load(response)!=m:raise RuntimeError('Remote release manifest differs from local manifest')
    print('Sampled public-read/CORS, catalog and release-manifest verification passed.')
    if a.activate:
        config=json.loads((a.site/'config.json').read_text(encoding='utf-8-sig'));config.update(assetBaseUrl=base,release=release);(a.site/'config.json').write_text(json.dumps(config,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print('Local site configured. Review and publish the website separately.')
else:print('Dry-run only. Add --upload or --verify-only; --activate updates the local site only after verification.')
