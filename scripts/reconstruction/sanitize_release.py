"""Build a separate redacted resource release using calibrated upstream masks.

Requires NumPy/OpenCV. Source images and clouds remain unchanged. Rectangles
are reviewed on upstream images, then rectified/resized/cropped by calibration.
Depth and full/preview PLY use the same pixel mask. Downloads contain no hidden
unredacted image layer or masked-out vertices. Private audit stays outside site.
"""
import argparse,copy,gzip,hashlib,json,re
from pathlib import Path
import cv2
import numpy as np
from build_release import read_ply,preview_bytes,PROPERTIES

DT=np.dtype([('xyz','<f4',3),('rgb','u1',3)])
cv2.setNumThreads(2)
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def write(p,value):p.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def image(p):
    im=cv2.imdecode(np.fromfile(p,np.uint8),cv2.IMREAD_COLOR)
    if im is None:raise ValueError('Unreadable image '+str(p))
    return im
def save(p,im):
    ok,encoded=cv2.imencode(p.suffix,im)
    assert ok
    encoded.tofile(p)
def inside(root,relative):
    p=(root/relative).resolve()
    if not p.is_relative_to(root.resolve()):raise ValueError('Path escapes resource directory')
    return p

def rectify_mask(r,g,review):
    w,h=g['size_full'];hh,ww=g['input_hw'];cx,cy=g['crop_xy'];div=g['divisor']
    raw=np.zeros((h,w),np.uint8)
    pw,ph=review['previewSize']
    assert abs(w/h-pw/ph)<.01
    for region in review['regions']:
        x0,y0,x1,y1=region['rect']
        # Add a small source margin before rectification to cover antialiasing.
        x0=max(0,int(np.floor((x0-2)*w/pw)));x1=min(w,int(np.ceil((x1+2)*w/pw)))
        y0=max(0,int(np.floor((y0-2)*h/ph)));y1=min(h,int(np.ceil((y1+2)*h/ph)))
        raw[y0:y1,x0:x1]=255
    if not raw.any():return np.zeros((hh,ww),bool)
    c=next(c for c in r['parameters']['Cameras'] if c['id']==r['cam'])
    mx,my=cv2.initUndistortRectifyMap(np.array(c['K']).reshape(3,3),np.array(c['D'])[[0,1,3,4,2]],np.array(g['R_rect_left']),np.array(g['P_left']),(w,h),cv2.CV_32FC1)
    rect=cv2.remap(raw,mx,my,cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT,borderValue=0)
    mask=cv2.resize(rect,(round(w/div),round(h/div)),interpolation=cv2.INTER_AREA)[cy:cy+hh,cx:cx+ww]>0
    return cv2.dilate(mask.astype(np.uint8),np.ones((5,5),np.uint8))>0

def project(points,g):
    rect=(points['xyz'].astype(np.float64)@np.array(g['R_world_to_left']).T+np.array(g['t_world_to_left_mm'])/1000)@np.array(g['R_rect_left']).T
    p=np.array(g['P_left']);uv=rect[:,:2]/rect[:,2,None]*[p[0,0],p[1,1]]+[p[0,2],p[1,2]]
    grid=(uv+.5)/g['divisor']-.5-np.array(g['crop_xy']);pixel=np.rint(grid).astype(np.int32)
    err=float(np.max(np.abs(grid-pixel))) if len(pixel) else 0
    assert err<.002,err
    h,w=g['input_hw'];x,y=pixel.T
    assert (x>=0).all() and (x<w).all() and (y>=0).all() and (y<h).all()
    return x,y,rect[:,2],err

def build(a):
    source=a.source.resolve();output=a.output.resolve();site=a.site.resolve()
    if output.exists() or output.is_relative_to(site) or output==source:raise ValueError('Use a new resource directory outside site/source')
    catalog=copy.deepcopy(read(source/'catalog.json'));reviews=read(a.masks)['cases']
    rows={r['case']:r for r in read(a.upstream/'plan.json')['rows']}
    catalog.update(release=a.release,maxDepthM=1200,defaultDepthM=1000)
    for index,s in enumerate(catalog['scenes'],1):
        s['name']=f'场景 {index:03d}'
        s.pop('label',None)
    for c in catalog['captures']:
        if c['snow']:c.update(winter=True,condition='冬季')
    output.mkdir(parents=True);auditdir=output.parent.parent/'privacy-review'/a.release;auditdir.mkdir(parents=True)
    files=[];audit=[];thumbnails=[]
    for c in catalog['captures']:
        for cam,lens in enumerate(['wide','tele']):
            v=c['views'][lens];case=(c['capture'] if c['snow'] else c['id'])+'_cam'+str(cam)
            r=rows[case];g=read(a.upstream/'cases'/case/'summary.json')['geometry']
            mask=rectify_mask(r,g,reviews[case]);original=image(inside(source,v['image']));assert original.shape[:2]==mask.shape
            n,payload=read_ply(inside(source,v['cloud']));assert n==v['points']
            points=np.frombuffer(payload,DT);x,y,z,err=project(points,g)
            assert (z>0).all() and (z<=1000.01).all()
            reject=mask[y,x];retained=points[~reject].copy()
            extra=np.load(a.extension/(case+'.npz'));assert int(extra['original_count'])==n
            ex,ey,ez=extra['x'],extra['y'],extra['z'];assert (ez>1000).all() and (ez<=1200).all()
            allow=~mask[ey,ex];ex,ey,ez=ex[allow],ey[allow],ez[allow]
            p=np.array(g['P_left']);uf=(ex.astype(np.float64)+g['crop_xy'][0]+.5)*g['divisor']-.5;vf=(ey.astype(np.float64)+g['crop_xy'][1]+.5)*g['divisor']-.5
            rect=np.stack([(uf-p[0,2])*ez/p[0,0],(vf-p[1,2])*ez/p[1,1],ez],1)
            new=np.empty(len(ez),DT);new['xyz']=(rect@np.array(g['R_rect_left'])-np.array(g['t_world_to_left_mm'])/1000)@np.array(g['R_world_to_left']);new['rgb']=original[ey,ex][:,::-1]
            combined=np.concatenate([retained,new]);xx,yy,zz,newerr=project(combined,g)
            assert not mask[yy,xx].any() and (zz>0).all() and (zz<=1200.01).all()
            assert len(np.unique(yy*mask.shape[1]+xx))==len(combined)
            depth=np.zeros(mask.shape,np.float32);depth[yy,xx]=zz
            colors=cv2.applyColorMap(np.uint8(np.clip(1-np.log1p(depth)/np.log(1201),0,1)*255),cv2.COLORMAP_TURBO);colors[depth==0]=0
            sanitized=original.copy();sanitized[mask]=96
            v['image']=str(Path(v['image']).with_suffix('.png')).replace('\\','/')
            dest=inside(output,v['image']).parent;dest.mkdir(parents=True,exist_ok=True)
            save(inside(output,v['image']),sanitized);save(inside(output,v['depth']),colors)
            header=('ply\nformat binary_little_endian 1.0\ncomment Coordinates in metres; redacted display export\nelement vertex '+str(len(combined))+'\n'+'\n'.join(PROPERTIES)+'\nend_header\n').encode('ascii')
            data=combined.tobytes();inside(output,v['cloud']).write_bytes(header+data)
            pn,pb=preview_bytes(len(combined),data,120000);inside(output,v['preview']).write_bytes(gzip.compress(pb,compresslevel=6,mtime=0))
            v.update(points=len(combined),previewPoints=pn)
            # Exact decoded comparison: every unmasked pixel is unchanged.
            decoded=image(inside(output,v['image']));assert np.array_equal(decoded[~mask],original[~mask]);assert np.all(decoded[mask]==96);assert np.all(image(inside(output,v['depth']))[mask]==0)
            save(auditdir/(case+'-mask.png'),np.uint8(mask)*255)
            audit.append(dict(case=case,maskedPixels=int(mask.sum()),pixels=int(mask.size),originalPoints=n,removedPoints=int(reject.sum()),addedBeyond1000M=len(ez),points=len(combined),maxDepthM=float(zz.max()),projectionErrorPx=max(err,newerr),sourceCloudSha256=hashlib.sha256(inside(source,c['views'][lens]['cloud']).read_bytes()).hexdigest()))
            for field in ['image','depth','preview','cloud']:
                f=inside(output,v[field]);files.append(dict(path=v[field],bytes=f.stat().st_size,sha256=hashlib.sha256(f.read_bytes()).hexdigest()))
            h,w=sanitized.shape[:2];scale=min(240/w,160/h);thumb=cv2.resize(sanitized,(round(w*scale),round(h*scale)),interpolation=cv2.INTER_AREA)
            thumbnails.append((c['id']+'-'+lens+'.jpg',thumb))
        if len(audit)%20==0:print('Sanitized',len(audit),'views',flush=True)
    manifest=dict(schemaVersion=1,release=a.release,captures=len(catalog['captures']),views=len(audit),bytes=sum(f['bytes'] for f in files),files=files)
    write(output/'catalog.json',catalog);write(output/'release-manifest.json',manifest)
    write(auditdir/'audit.json',dict(views=len(audit),removedPoints=sum(v['removedPoints'] for v in audit),addedBeyond1000M=sum(v['addedBeyond1000M'] for v in audit),cases=audit))
    # Switch the site only after every view passes geometric/privacy checks.
    for name,thumb in thumbnails:save(site/'thumbnails'/name,thumb)
    config=read(site/'config.json');config.update(release=a.release,assetBaseUrl='')
    write(site/'catalog.json',catalog);write(site/'config.json',config)
    print(json.dumps({k:v for k,v in manifest.items() if k!='files'}),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for name in ['source','upstream','masks','extension','output','site']:p.add_argument('--'+name,type=Path,required=True)
    p.add_argument('--release',required=True);build(p.parse_args())
