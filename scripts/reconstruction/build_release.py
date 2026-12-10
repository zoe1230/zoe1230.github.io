"""Build a versioned public resource release from an existing review gallery.
Python 3.10+, standard library only. No inference and no modification of source data.
"""
import argparse, gzip, json, pathlib, re, shutil, struct, datetime, math

PROPERTIES = ['property float x','property float y','property float z','property uchar red','property uchar green','property uchar blue']

def load_catalog(source):
    text=(source/'catalog.js').read_text(encoding='utf-8-sig')
    match=re.fullmatch(r'\s*(?:window\.)?gallery\s*=\s*(\{.*\})\s*;?\s*', text, re.S)
    if not match: raise ValueError('Expected a plain window.gallery JSON assignment')
    return json.loads(match.group(1))

def child(root,relative):
    path=(root/relative).resolve()
    if not path.is_relative_to(root.resolve()): raise ValueError('Source path escapes gallery')
    return path

def read_ply(path):
    with path.open('rb') as f:
        lines=[]
        for _ in range(30):
            line=f.readline(256).decode('ascii').strip();lines.append(line)
            if line=='end_header':break
        if lines[-1]!='end_header' or 'format binary_little_endian 1.0' not in lines:raise ValueError(f'Unsupported PLY: {path}')
        if [l for l in lines if l.startswith('property ')]!=PROPERTIES:raise ValueError(f'Unexpected vertex schema: {path}')
        count=int(next(l for l in lines if l.startswith('element vertex ')).split()[-1]);data=f.read()
    if count<=0 or len(data)!=count*15:raise ValueError(f'Invalid PLY payload: {path}')
    return count,data

def preview_bytes(count,data,limit):
    n=min(count,limit)
    header=('ply\nformat binary_little_endian 1.0\ncomment Coordinates in metres; display sample\nelement vertex '+str(n)+'\n'+'\n'.join(PROPERTIES)+'\nend_header\n').encode('ascii')
    payload=b''.join(data[(i*count//n)*15:(i*count//n)*15+15] for i in range(n))
    return n,header+payload

def build(source,site,output,release,limit,matrices,selection=None):
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}',release):raise ValueError('Invalid release name')
    if not 1000<=limit<=500000:raise ValueError('Preview points must be 1000..500000')
    if output.resolve().is_relative_to(site.resolve()):raise ValueError('Large assets must stay outside public/reconstruction')
    if output.exists() and any(output.iterdir()):raise ValueError('Use an empty/new release directory; published releases are immutable')
    original=load_catalog(source)
    source_count=len(original['captures'])
    if selection:
        ids=selection['captures'];known={c['id']:c for c in original['captures']}
        if len(ids)!=len(set(ids)) or any(i not in known for i in ids):raise ValueError('Unknown or duplicate selection ID')
        protected={c['id'] for c in original['captures'] if c['snow']}|set(selection.get('protected',[]))
        if not protected.issubset(ids):raise ValueError('Selection omits protected conditions')
        original['captures']=[known[i] for i in ids]
        if {c['scene'] for c in original['captures']}!={s['id'] for s in original['scenes']}:raise ValueError('Selection omits a scene')
        for s in original['scenes']:
            if sum(c['scene']==s['id'] and c['id'] not in protected for c in original['captures'])>2:raise ValueError('Too many ordinary captures')
    for c in original['captures']:
        for side in c['views']:
            matrix=matrices.get(c['id']+'/'+side)
            if not isinstance(matrix,list) or len(matrix)!=12 or not all(isinstance(v,(int,float)) and math.isfinite(v) for v in matrix):raise ValueError('Missing/invalid view transform: '+c['id']+'/'+side)
    output.mkdir(parents=True,exist_ok=True);site.mkdir(parents=True,exist_ok=True)
    result={'schemaVersion':1,'release':release,'maxDepthM':1000,'coordinateSystem':'world-metres','viewerCoordinateSystem':'rectified-left-camera-metres','scenes':original['scenes'],'captures':[]}
    if selection:result['selection']={'sourceRelease':selection['sourceRelease'],'sourceCaptures':source_count,'regularLimitPerScene':2,'protected':sorted(protected)}
    files=[];total=0
    for c in original['captures']:
        record={k:c[k] for k in ['id','scene','capture','snow']};record['views']={}
        condition=selection.get('conditions',{}).get(c['id'],'雪天' if c['snow'] else '') if selection else ''
        if condition:record['condition']=condition
        if set(c['views'])!={'wide','tele'}:raise ValueError('Expected paired wide/tele views')
        for side,v in c['views'].items():
            src=child(source,v['folder']);rel=pathlib.PurePosixPath('scenes',c['scene'],c['capture'],side);dest=child(output,str(rel));dest.mkdir(parents=True,exist_ok=True)
            count,data=read_ply(src/'cloud.ply')
            if count!=v['points']:raise ValueError('Catalog and PLY point counts differ')
            pn,preview=preview_bytes(count,data,limit)
            (dest/'preview.ply.gz').write_bytes(gzip.compress(preview,compresslevel=6,mtime=0))
            for name in ['image.jpg','depth.png','cloud.ply']:shutil.copy2(src/name,dest/name)
            record['views'][side]={'viewMatrix':matrices[c['id']+'/'+side],'points':count,'previewPoints':pn,'note':v.get('note',''),'image':str(rel/'image.jpg'),'depth':str(rel/'depth.png'),'preview':str(rel/'preview.ply.gz'),'cloud':str(rel/'cloud.ply')}
            for name in ['image.jpg','depth.png','preview.ply.gz','cloud.ply']:
                f=dest/name;files.append({'path':str(rel/name),'bytes':f.stat().st_size});total+=f.stat().st_size
        result['captures'].append(record)
        if len(result['captures'])%20==0:print('Prepared',len(result['captures']),'captures',flush=True)
    scene_ids={s['id'] for s in result['scenes']}
    if len({c['id'] for c in result['captures']})!=len(result['captures']) or any(c['scene'] not in scene_ids for c in result['captures']):raise ValueError('Invalid catalog identities')
    text=json.dumps(result,ensure_ascii=False,indent=2)+'\n';(output/'catalog.json').write_text(text,encoding='utf8');(site/'catalog.json').write_text(text,encoding='utf8')
    shutil.copy2(source/'distance_scale.png',site/'depth-scale.png')
    manifest={'schemaVersion':1,'release':release,'captures':len(result['captures']),'views':len(result['captures'])*2,'bytes':total,'files':files}
    (output/'release-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf8')
    config=json.loads((site/'config.json').read_text(encoding='utf-8-sig'));config['release']=release;config['assetBaseUrl']='';(site/'config.json').write_text(json.dumps(config,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps({k:v for k,v in manifest.items() if k!='files'},ensure_ascii=False),flush=True)
    return result

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--source',type=pathlib.Path,required=True);p.add_argument('--site',type=pathlib.Path,required=True);p.add_argument('--output',type=pathlib.Path,required=True);p.add_argument('--release',required=True);p.add_argument('--view-matrices',type=pathlib.Path,required=True);p.add_argument('--preview-points',type=int,default=120000);p.add_argument('--selection',type=pathlib.Path);a=p.parse_args();build(a.source,a.site,a.output,a.release,a.preview_points,json.loads(a.view_matrices.read_text(encoding='utf-8-sig')),json.loads(a.selection.read_text(encoding='utf8')) if a.selection else None)
