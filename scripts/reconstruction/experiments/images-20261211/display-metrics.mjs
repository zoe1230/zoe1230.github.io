import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
const dir='.local-assets/image-lab/reference',report=JSON.parse(fs.readFileSync(dir+'/report.json'));
for(const row of report.views){
 const source=dir+'/'+row.id+'-'+row.lens+'.original.png',png=fs.readFileSync(source);
 const height=Math.round(png.readUInt32BE(20)*568/png.readUInt32BE(16));
 for(const v of row.variants){
  const p=spawnSync('ffmpeg',['-hide_banner','-i',source,'-i',v.file,'-filter_complex',`[0:v]scale=568:${height},format=yuv444p[a];[1:v]scale=568:${height},format=yuv444p[b];[a][b]ssim`,'-frames:v','1','-f','null','-'],{encoding:'utf8',windowsHide:true});
  if(p.status)throw Error(p.stderr);v.ssim568=Number(p.stderr.match(/All:([\d.]+)/)[1]);
 }
}
fs.writeFileSync(dir+'/report.json',JSON.stringify(report,null,2));
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
for(const name of report.views[0].variants.map(v=>v.name)){
 const variants=report.views.map(r=>r.variants.find(v=>v.name===name));
 console.log(JSON.stringify({name,bytes:mean(variants.map(v=>v.bytes)),ssim880:mean(variants.map(v=>v.ssim)),ssim568:mean(variants.map(v=>v.ssim568)),minSSIM568:Math.min(...variants.map(v=>v.ssim568))}));
}
// 100% display-scale comparison: original / existing 880 WebP / candidate 640 WebP.
for(const id of ['scene_028_capture_083-tele','scene_009_capture_037-tele']){
 const source=dir+'/'+id+'.original.png',png=fs.readFileSync(source),h=Math.round(png.readUInt32BE(20)*568/png.readUInt32BE(16));
 const p=spawnSync('ffmpeg',['-y','-hide_banner','-loglevel','error','-i',source,'-i','public/reconstruction/quick/v2/'+id+'.webp','-i',dir+'/'+id+'.webp640.webp','-filter_complex',`[0:v]scale=568:${h}[a];[1:v]scale=568:${h}[b];[2:v]scale=568:${h}[c];[a][b][c]hstack=inputs=3`,'-frames:v','1',dir+'/'+id+'.comparison.png'],{encoding:'utf8',windowsHide:true});if(p.status)throw Error(p.stderr);
}
