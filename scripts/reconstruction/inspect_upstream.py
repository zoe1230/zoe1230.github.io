"""Fetch read-only source-image previews for a local privacy review (never publish)."""
from pathlib import Path
import subprocess, json, io, tarfile, cv2, numpy as np

ROOT = Path(__file__).resolve().parents[3]
WEBSITE = ROOT / 'website'
AUDIT = WEBSITE / '.local-assets/privacy-review'
AUDIT.mkdir(parents=True, exist_ok=True)
CAT = json.loads((WEBSITE / 'public/reconstruction/catalog.json').read_text(encoding='utf8'))
CASES = [((c['capture'] if c['snow'] else c['id']) + '_cam' + str(i)) for c in CAT['captures'] for i in (0,1)]
# Host/account/key locations belong only in the ignored local review settings.
SSH = json.loads((AUDIT/'source-connection.json').read_text(encoding='utf8'))['ssh']

def fetch():
    code = '''
import json,cv2,sys,tarfile,io
from pathlib import Path
cv2.setNumThreads(2)
rows={r['case']:r for r in json.loads(Path('/data/sgt-all-quarter-20261210/plan.json').read_text())['rows']}
with tarfile.open(fileobj=sys.stdout.buffer,mode='w|') as tar:
 for case in CASES:
  r=rows[case]
  if r['season']=='snow':continue
  cid=r['cam'];p=Path(r['path'])/'cap'/f'cap_0{cid}_0{cid+5}.jpg'
  im=cv2.imread(str(p));assert im is not None,(case,p)
  h,w=im.shape[:2];im=cv2.resize(im,(720,round(h*720/w)))
  b=cv2.imencode('.jpg',im,[cv2.IMWRITE_JPEG_QUALITY,92])[1].tobytes()
  t=tarfile.TarInfo(case+'.jpg');t.size=len(b);tar.addfile(t,io.BytesIO(b))
'''.replace('CASES',repr(CASES))
    result=subprocess.run(SSH+['/data/vidmap-runtime/experimental-gpu/env/bin/python -'],input=code.encode(),stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True)
    with tarfile.open(fileobj=io.BytesIO(result.stdout)) as tar:
        for member in tar:
            assert Path(member.name).name==member.name
            (AUDIT/member.name).write_bytes(tar.extractfile(member).read())
    for case in CASES:
        if case.startswith('scene_'):continue
        capture,cam=case.split('_cam');cid=int(cam)
        p=ROOT/'debug_outputs/sgt_two_scenes_20261203/snow_calibration_20261209/extracted'/capture/'measure/cap'/f'cap_0{cid}_0{cid+5}.jpg'
        im=cv2.imdecode(np.fromfile(p,np.uint8),cv2.IMREAD_COLOR);h,w=im.shape[:2]
        cv2.imencode('.jpg',cv2.resize(im,(720,round(h*720/w))))[1].tofile(AUDIT/(case+'.jpg'))
    print('Source previews:',len(CASES),flush=True)

def sheets():
    for start in range(0,len(CASES),16):
        canvas=np.full((4*394,4*360,3),245,np.uint8)
        for j,case in enumerate(CASES[start:start+16]):
            im=cv2.imdecode(np.fromfile(AUDIT/(case+'.jpg'),np.uint8),1)
            h,w=im.shape[:2];im=cv2.resize(im,(360,round(h*360/w)))
            x=(j%4)*360;y=(j//4)*394
            canvas[y+30:y+30+min(360,len(im)),x:x+360]=im[:360]
            cv2.putText(canvas,f'{start+j:03} {case.replace("scene_","").replace("capture_","")}',(x+3,y+18),cv2.FONT_HERSHEY_SIMPLEX,.4,(0,0,0),1)
        cv2.imencode('.jpg',canvas,[cv2.IMWRITE_JPEG_QUALITY,92])[1].tofile(AUDIT/f'sheet-{start//16:02}.jpg')
    (AUDIT/'cases.json').write_text(json.dumps(CASES),encoding='utf8')

if __name__=='__main__':
    fetch();sheets()
