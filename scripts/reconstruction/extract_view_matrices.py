"""Extract only display transforms; never copy model settings or calibration reports to the public site."""
import argparse,json,pathlib,math
p=argparse.ArgumentParser();p.add_argument('--results',type=pathlib.Path,required=True);p.add_argument('--output',type=pathlib.Path,required=True);a=p.parse_args()
s=(a.results/'data.js').read_text(encoding='utf-8-sig').strip();rows=json.loads(s[s.index('{'):].rstrip(';'))['rows'];matrices={}
def mul(a,b):return [[sum(a[i][k]*b[k][j] for k in range(3)) for j in range(3)] for i in range(3)]
for row in rows:
 g=json.loads((a.results/'cases'/row['id']/'summary.json').read_text(encoding='utf-8-sig'))['geometry'];rect=g['R_rect_left'];r=mul(rect,g['R_world_to_left']);t=[sum(rect[i][k]*g['t_world_to_left_mm'][k]/1000 for k in range(3)) for i in range(3)]
 key=row['scene']+'_'+row['capture']+'/'+('wide' if row['cam']==0 else 'tele');m=[v for i in range(3) for v in r[i]+[t[i]]]
 if not all(math.isfinite(v) for v in m):raise ValueError('Nonfinite view transform')
 if key in matrices:raise ValueError('Duplicate view')
 matrices[key]=m
a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_text(json.dumps(matrices,indent=2)+'\n',encoding='utf8');print('Display transforms:',len(matrices))
