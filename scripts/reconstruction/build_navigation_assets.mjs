// Navigation-only images, built from the checksummed redacted release.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
const args=process.argv.slice(2),option=(n,d)=>args.includes(n)?args[args.indexOf(n)+1]:d;
const assets=path.resolve(option('--assets','.local-assets/releases/20261210-redacted-v2'));
const site=path.resolve(option('--site','public/reconstruction'));
const catalog=JSON.parse(await fs.readFile(path.join(site,'catalog.json'),'utf8'));
const release=JSON.parse(await fs.readFile(path.join(assets,'release-manifest.json'),'utf8'));
if(release.release!==catalog.release)throw Error('Release mismatch');
const hashes=new Map(release.files.map(f=>[f.path,f.sha256]));
const output=path.join(site,'thumbnails/v2');await fs.mkdir(output,{recursive:true});
const views=[];
for(const c of catalog.captures)for(const lens of ['wide','tele']){
 if(!/^[a-zA-Z0-9_-]+$/.test(c.id))throw Error('Invalid ID');
 const relative=c.views[lens].image,source=path.resolve(assets,relative);
 if(!source.startsWith(assets+path.sep))throw Error('Outside release');
 const bytes=await fs.readFile(source);
 if(createHash('sha256').update(bytes).digest('hex')!==hashes.get(relative))throw Error('Checksum mismatch: '+relative);
 const name=c.id+'-'+lens+'.webp',dest=path.join(output,name);
 await new Promise((resolve,reject)=>{
  const p=spawn(option('--ffmpeg','ffmpeg'),['-hide_banner','-loglevel','error','-y','-i','pipe:0','-map_metadata','-1','-frames:v','1','-vf','scale=196:136:force_original_aspect_ratio=increase:flags=lanczos,crop=196:136','-c:v','libwebp','-quality','64','-compression_level','6',dest],{windowsHide:true});
  let error='';p.stderr.on('data',b=>error+=b);p.on('error',reject);p.stdin.on('error',reject);p.on('close',code=>code?reject(Error(error)):resolve());p.stdin.end(bytes);
 });
 const data=await fs.readFile(dest);views.push({id:c.id,lens,file:name,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});
}
await fs.writeFile(path.join(output,'manifest.json'),JSON.stringify({release:catalog.release,width:196,height:136,quality:64,views},null,2)+'\n');
console.log(JSON.stringify({count:views.length,bytes:views.reduce((n,v)=>n+v.bytes,0)}));
