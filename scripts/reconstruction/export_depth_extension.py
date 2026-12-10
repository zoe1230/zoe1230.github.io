"""Read cached upstream disparity on stdin-configured host; stream only 1000..1200m samples.

Run on the source host: python export_depth_extension.py < request.json > extension.tar
The source cache is read-only. No inference or source-file changes are performed.
"""
import sys, json, io, tarfile
from pathlib import Path
import cv2
import numpy as np

cv2.setNumThreads(2)
request = json.load(sys.stdin)
root = Path(request['root'])
rows = {r['case']: r for r in json.loads((root/'plan.json').read_text())['rows']}

def validity(r,g,side):
    cams={c['id']:c for c in r['parameters']['Cameras']}
    c=cams[r['cam']+(0 if side=='left' else 2)]
    w,h=g['size_full'];hh,ww=g['input_hw'];cx,cy=g['crop_xy'];div=g['divisor']
    mx,my=cv2.initUndistortRectifyMap(np.array(c['K']).reshape(3,3),np.array(c['D'])[[0,1,3,4,2]],np.array(g['R_rect_'+side]),np.array(g['P_'+side]),(w,h),cv2.CV_32FC1)
    valid=(mx>=0)&(mx<w-1)&(my>=0)&(my<h-1)
    return cv2.resize(np.uint8(valid)*255,(round(w/div),round(h/div)),interpolation=cv2.INTER_AREA)[cy:cy+hh,cx:cx+ww]==255

with tarfile.open(fileobj=sys.stdout.buffer,mode='w|') as tar:
    for index,case in enumerate(request['cases']):
        r=rows[case];q=root/'cases'/case
        g=json.loads((q/'summary.json').read_text())['geometry']
        raw=Path(r['snow_result']) if r['season']=='snow' else q/'raw_sgt'
        saved=json.loads((raw/'geometry.json').read_text())
        for key in ('input_hw','crop_xy','P_left','P_right','divisor','depth_offset_full_px'):
            assert np.allclose(g[key],saved[key]),(case,key)
        with np.load(raw/'result.npz') as data:
            d=data['disparity'];info=data['smol_info'].astype(np.float32)
        pi=np.float32(1)/(np.float32(1)+np.exp(np.clip(info[1]-info[0],-60,60)))
        scale=np.exp(np.clip(info[2],-30,30))
        risk=pi*np.exp(-np.float32(3)/scale)+(np.float32(1)-pi)*np.exp(-np.float32(3))
        if r['season']=='snow':
            with np.load(Path(r['snow_input'])/'quarter.npz') as data:lv=data['left_valid'];rv=data['right_valid']
        else:lv=validity(r,g,'left');rv=validity(r,g,'right')
        yy,xx=np.indices(d.shape,np.float32);wx=xx-d
        denom=d*g['divisor']+g['depth_offset_full_px']
        depth=np.divide(-np.array(g['P_right'])[0,3]/1000,denom,out=np.full_like(d,np.nan),where=denom>0)
        valid=lv&(d>0)&(wx>=0)&(wx<=d.shape[1]-1)&(cv2.remap(rv.astype(np.float32),wx,yy,cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT,borderValue=0)>.9999)&np.isfinite(depth)&(depth>0)&(risk.astype(np.float64)<=.75)
        count=int((valid&(depth<=1000)).sum())
        assert count==request['counts'][case],(case,count,request['counts'][case])
        take=valid&(depth>1000)&(depth<=1200)
        y,x=np.nonzero(take);buf=io.BytesIO()
        np.savez_compressed(buf,x=x.astype(np.uint16),y=y.astype(np.uint16),z=depth[take],original_count=np.array(count))
        payload=buf.getvalue();member=tarfile.TarInfo(case+'.npz');member.size=len(payload);tar.addfile(member,io.BytesIO(payload))
        print(f'{index+1}/{len(request["cases"])} {case}: +{len(x)}',file=sys.stderr,flush=True)
