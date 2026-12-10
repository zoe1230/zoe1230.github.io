// Convert only checksummed, public 8-bit colour depth visualizations. Never encode numeric depth data.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
const args=process.argv.slice(2),option=(key,fallback)=>args.includes(key)?args[args.indexOf(key)+1]:fallback;
const assets=path.resolve(option('--assets','.local-assets/releases/20261210-redacted-v2'));
const site=path.resolve(option('--site','public/reconstruction'));
const output=path.join(site,'quick/depth-v1');
const catalog=JSON.parse(await fs.readFile(path.join(site,'catalog.json'),'utf8'));
const release=JSON.parse(await fs.readFile(path.join(assets,'release-manifest.json'),'utf8'));
if(release.release!==catalog.release)throw Error('Release mismatch');
const files=new Map(release.files.map(f=>[f.path,f]));
const sha=data=>createHash('sha256').update(data).digest('hex');
function run(args){return new Promise((resolve,reject)=>{
 const child=spawn(option('--ffmpeg','ffmpeg'),['-hide_banner','-loglevel','error',...args],{windowsHide:true});
 const chunks=[];let error='';child.stdout.on('data',c=>chunks.push(c));child.stderr.on('data',c=>error+=c);
 child.on('error',reject);child.on('close',code=>code?reject(Error(error||'FFmpeg failed')):resolve(Buffer.concat(chunks)));
});}
await fs.mkdir(output,{recursive:true});
const jobs=catalog.captures.flatMap(c=>Object.entries(c.views).map(([lens,v])=>({id:c.id,lens,source:v.depth})));
let cursor=0;const views=[];
await Promise.all(Array.from({length:4},async()=>{while(cursor<jobs.length){
 const job=jobs[cursor++];if(!/^[A-Za-z0-9_-]+$/.test(job.id)||!['wide','tele'].includes(job.lens))throw Error('Invalid view');
 const source=path.resolve(assets,job.source);if(!source.startsWith(assets+path.sep))throw Error('Source outside release');
 const png=await fs.readFile(source);if(sha(png)!==files.get(job.source)?.sha256)throw Error('Source checksum mismatch');
 if(png.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||png[24]!==8||![2,6].includes(png[25]))throw Error('Expected 8-bit RGB/RGBA PNG visualization');
 // Current public PNGs have no colour-profile/gamma metadata. Do not silently strip future profiles.
 for(let p=8;p<png.length;p+=12+png.readUInt32BE(p)){
  if(!['IHDR','IDAT','IEND'].includes(png.toString('ascii',p+4,p+8)))throw Error('Review PNG metadata before converting: '+job.source);
 }
 const file=job.id+'-'+job.lens+'.webp',dest=path.join(output,file);
 await run(['-y','-i',source,'-map_metadata','-1','-frames:v','1','-c:v','libwebp','-lossless','1','-compression_level','6',dest]);
 const [a,b]=await Promise.all([source,dest].map(f=>run(['-i',f,'-frames:v','1','-pix_fmt','rgba','-f','rawvideo','-'])));
 if(!a.equals(b))throw Error('Decoded pixels changed: '+file);
 const webp=await fs.readFile(dest),useWebp=webp.length<png.length;
 if(!useWebp)await fs.unlink(dest);
 views.push({...job,file:useWebp?file:null,width:png.readUInt32BE(16),height:png.readUInt32BE(20),sourceBytes:png.length,bytes:useWebp?webp.length:png.length,sourceSha256:sha(png),sha256:sha(useWebp?webp:png),rgbaSha256:sha(a)});
 if(views.length%40===0)console.log('Verified depth images: '+views.length);
}}));
views.sort((a,b)=>a.id.localeCompare(b.id)||a.lens.localeCompare(b.lens));
await fs.writeFile(path.join(output,'manifest.json'),JSON.stringify({release:catalog.release,version:1,format:'lossless-webp-rgba-verified',views},null,2)+'\n');
console.log(JSON.stringify({views:views.length,converted:views.filter(v=>v.file).length,before:views.reduce((s,v)=>s+v.sourceBytes,0),after:views.reduce((s,v)=>s+v.bytes,0)}));
