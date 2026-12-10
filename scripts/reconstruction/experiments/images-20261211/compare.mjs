// Reproducible candidate comparison; writes only to ignored local experiment output.
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
const out=path.resolve('.local-assets/image-lab/reference');await fs.mkdir(out,{recursive:true});
const site='public/reconstruction',assets='.local-assets/releases/20261210-redacted-v2';
const catalog=JSON.parse(await fs.readFile(site+'/catalog.json','utf8'));
const release=JSON.parse(await fs.readFile(assets+'/release-manifest.json','utf8'));
const manifest=JSON.parse(await fs.readFile(site+'/quick/v2/manifest.json','utf8'));
const sorted=[...manifest.views].sort((a,b)=>a.imageBytes-b.imageBytes);
const selected=[...new Map([...Array.from({length:9},(_,i)=>sorted[Math.round(i*(sorted.length-1)/8)]),...manifest.views.filter(v=>v.id==='scene_028_capture_083')].map(v=>[v.id+'/'+v.lens,v])).values()];
function run(args,level='error'){return new Promise((resolve,reject)=>{const c=spawn('ffmpeg',['-hide_banner','-loglevel',level,...args],{windowsHide:true});let stderr='';c.stderr.on('data',b=>stderr+=b);c.stdout.resume();c.on('error',reject);c.on('close',code=>code?reject(Error(stderr)):resolve(stderr));});}
const results=[];let cursor=0;
await Promise.all(Array.from({length:2},async()=>{while(cursor<selected.length){
 const v=selected[cursor++],stem=v.id+'-'+v.lens,view=catalog.captures.find(c=>c.id===v.id).views[v.lens];
 const source=path.join(assets,view.image),png=await fs.readFile(source);
 if(createHash('sha256').update(png).digest('hex')!==release.files.find(f=>f.path===view.image)?.sha256)throw Error('Source mismatch');
 const originals=path.join(out,stem+'.original.png');await run(['-y','-i',source,'-vf','scale=880:-1','-frames:v','1',originals]);
 const targetHeight=(await fs.readFile(originals)).readUInt32BE(20);
 const variants=[{name:'webp880',file:path.resolve(site+'/quick/v2/'+stem+'.webp'),bytes:v.imageBytes},{name:'webp480',file:path.resolve(site+'/quick/v2/'+stem+'.480.webp'),bytes:v.smallImageBytes},
 {name:'webp640',width:640,args:['-c:v','libwebp','-quality','80','-compression_level','6'],ext:'webp'},
 ...[26,30,34].map(crf=>({name:'avif880q'+crf,width:880,args:['-c:v','libaom-av1','-still-picture','1','-cpu-used','6','-crf',String(crf),'-b:v','0','-pix_fmt','yuv420p','-threads','2'],ext:'avif'}))];
 for(const variant of variants){
  if(!variant.file){variant.file=path.join(out,stem+'.'+variant.name+'.'+variant.ext);await run(['-y','-i',source,'-map_metadata','-1','-vf','scale='+variant.width+':-1','-frames:v','1',...variant.args,variant.file]);variant.bytes=(await fs.stat(variant.file)).size;}
  // Compare at the source's 880px width; no metric compares differently sized images.
  const log=await run(['-i',originals,'-i',variant.file,'-filter_complex','[0:v]format=yuv444p[a];[1:v]scale=880:'+targetHeight+',format=yuv444p[b];[a][b]ssim','-frames:v','1','-f','null','-'],'info');
  variant.ssim=Number(log.match(/All:([\d.]+)/)?.[1]);delete variant.args;
 }
 results.push({id:v.id,lens:v.lens,width:v.width,height:v.height,variants});console.log('Compared '+stem);
}}));
await fs.writeFile(path.join(out,'report.json'),JSON.stringify({sampleSelection:'9 equally spaced ranks by 880px WebP bytes, plus default wide/tele',views:results},null,2)+'\n');
console.log(JSON.stringify(results.map(r=>({view:r.id+'/'+r.lens,variants:r.variants.map(v=>({name:v.name,bytes:v.bytes,ssim:v.ssim}))})),null,2));
