// Derive public display assets exclusively from the checksummed, redacted release.
// SMC2 stores the original XYZRGB bytes in byte planes, then gzip compresses them.
// No coordinate quantization, calibration export, or reconstruction from colour maps.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync, gunzipSync} from 'node:zlib';
import {spawn} from 'node:child_process';
import {frameCamera} from '../../public/reconstruction/cloud-framing.mjs';

const args = process.argv.slice(2), option = (name, fallback) => args.includes(name) ? args[args.indexOf(name)+1] : fallback;
const assets = path.resolve(option('--assets', '.local-assets/releases/20261210-redacted-v2'));
const site = path.resolve(option('--site', 'public/reconstruction'));
const ffmpeg = option('--ffmpeg', 'ffmpeg');
const catalog = JSON.parse(await fs.readFile(path.join(site, 'catalog.json'), 'utf8'));
const release = JSON.parse(await fs.readFile(path.join(assets, 'release-manifest.json'), 'utf8'));
if (release.release !== catalog.release) throw Error('Release mismatch');
const files = new Map(release.files.map(file => [file.path, file]));
const output = path.join(site, 'quick/v2');
await fs.mkdir(output, {recursive:true});
async function checked(relative) {
  const file = path.resolve(assets, relative);
  if (!file.startsWith(assets + path.sep)) throw Error('Source outside release');
  const bytes = await fs.readFile(file);
  if (createHash('sha256').update(bytes).digest('hex') !== files.get(relative)?.sha256) throw Error('Checksum mismatch: ' + relative);
  return bytes;
}
function encode(input, destination, width, rawSize) {
  const inputArgs = rawSize ? ['-f','rawvideo','-pixel_format','rgb24','-video_size',rawSize] : [];
  return new Promise((resolve,reject) => {
    const child = spawn(ffmpeg, ['-hide_banner','-loglevel','error','-y',...inputArgs,'-i','pipe:0',
      '-map_metadata','-1','-frames:v','1',...(width ? ['-vf',`scale=${width}:-1`] : []),
      '-c:v','libwebp','-quality','80','-compression_level','6',destination], {windowsHide:true});
    let error=''; child.stderr.on('data', data=>error+=data);
    child.on('error',reject); child.stdin.on('error',reject);
    child.on('close',code=>code ? reject(Error(error || 'WebP encoding failed')) : resolve());
    child.stdin.end(input);
  });
}
function cameraPoints(body, count, m) {
  const positions = new Float32Array(count*3);
  for(let i=0;i<count;i++) {
    const o=i*15, x=body.readFloatLE(o),y=body.readFloatLE(o+4),z=body.readFloatLE(o+8);
    for(let row=0;row<3;row++) positions[i*3+row]=m[row*4]*x+m[row*4+1]*y+m[row*4+2]*z+m[row*4+3];
  }
  return positions;
}
function poster(body,count,m,width=880,height=420) {
  const positions=cameraPoints(body,count,m);
  const frame=frameCamera(positions,count,width/height,1000);
  const rgb=Buffer.alloc(width*height*3), depth=new Float32Array(width*height).fill(Infinity);
  for(let i=0;i<rgb.length;i+=3) {rgb[i]=25;rgb[i+1]=30;rgb[i+2]=32;}
  if(!frame) return rgb;
  const back=frame.target.map(v=>-v/frame.distance), length=Math.hypot(back[0],back[2]);
  const right=[back[2]/length,0,-back[0]/length];
  const up=[back[1]*right[2],back[2]*right[0]-back[0]*right[2],-back[1]*right[0]];
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2], tan=Math.tan(frame.fov*Math.PI/360);
  for(let i=0;i<count;i++) {
    const p=[positions[i*3],-positions[i*3+1],-positions[i*3+2]], z=-p[2];
    if(!Number.isFinite(z)||z<=0||z>1000) continue;
    const forward=-dot(p,back); if(forward<=0) continue;
    const x=(.5+dot(p,right)/(2*forward*tan*width/height))*width;
    const y=(.5-dot(p,up)/(2*forward*tan))*height;
    for(let py=Math.ceil(y-.8);py<=Math.floor(y+.8);py++) for(let px=Math.ceil(x-.8);px<=Math.floor(x+.8);px++) {
      if(px<0||py<0||px>=width||py>=height) continue;
      const pixel=py*width+px; if(forward>=depth[pixel]) continue; depth[pixel]=forward;
      body.copy(rgb,pixel*3,i*15+12,i*15+15);
    }
  }
  return rgb;
}
async function build({capture,lens,view}) {
  const stem=capture.id+'-'+lens;
  if(!/^[A-Za-z0-9_-]+$/.test(stem)) throw Error('Invalid identifier');
  const image=await checked(view.image), source=gunzipSync(await checked(view.preview));
  const offset=source.indexOf('end_header\n')+11, header=source.subarray(0,offset).toString();
  const sourceCount=Number(header.match(/element vertex (\d+)/)?.[1]);
  if(offset<11 || source.length!==offset+sourceCount*15) throw Error('Unexpected source layout');
  const count=Math.min(60000,sourceCount), body=Buffer.alloc(count*15);
  // Jitter within disjoint strata to avoid periodic stripes on facades and wires.
  // Deterministic integer hashing keeps rebuilds stable and never duplicates points.
  for(let i=0;i<count;i++) {
    const first=Math.floor(i*sourceCount/count),last=Math.floor((i+1)*sourceCount/count);
    let hash=(i+1)>>>0;hash=Math.imul(hash^(hash>>>16),0x7feb352d);hash=Math.imul(hash^(hash>>>15),0x846ca68b);hash=(hash^(hash>>>16))>>>0;
    const o=offset+(first+hash%(last-first))*15;source.copy(body,i*15,o,o+15);
  }
  const packed=Buffer.alloc(8+body.length); packed.write('SMC2');packed.writeUInt32LE(count,4);
  for(let field=0;field<15;field++) for(let i=0;i<count;i++) packed[8+field*count+i]=body[i*15+field];
  const cloud=gzipSync(packed,{level:9,mtime:0});
  await fs.writeFile(path.join(output,stem+'.cloud.gz'),cloud);
  const width=image.readUInt32BE(16),height=image.readUInt32BE(20);
  await encode(image,path.join(output,stem+'.webp'),Math.min(880,width));
  await encode(image,path.join(output,stem+'.480.webp'),Math.min(480,width));
  await encode(poster(body,count,view.viewMatrix),path.join(output,stem+'.poster.webp'),null,'880x420');
  await encode(poster(body,count,view.viewMatrix,440,480),path.join(output,stem+'.poster-mobile.webp'),null,'440x480');
  const size=async suffix=>(await fs.stat(path.join(output,stem+suffix))).size;
  return {id:capture.id,lens,points:count,width,height,cloudBytes:cloud.length,imageBytes:await size('.webp'),
    smallImageBytes:await size('.480.webp'),posterBytes:await size('.poster.webp'),smallPosterBytes:await size('.poster-mobile.webp'),sourcePreviewBytes:files.get(view.preview).bytes};
}
const jobs=catalog.captures.flatMap(capture=>Object.entries(capture.views).map(([lens,view])=>({capture,lens,view})));
const selected=option('--capture',null), queue=jobs.filter(j=>!selected||j.capture.id===selected), results=[];
let cursor=0;
await Promise.all(Array.from({length:4},async()=>{while(cursor<queue.length){const job=queue[cursor++];results.push(await build(job));}}));
results.sort((a,b)=>a.id.localeCompare(b.id)||a.lens.localeCompare(b.lens));
if(!selected) await fs.writeFile(path.join(output,'manifest.json'),JSON.stringify({release:catalog.release,version:2,format:'smc2-byteplanes-gzip',views:results},null,2)+'\n');
console.log(JSON.stringify({views:results.length,bytes:results.reduce((sum,v)=>sum+v.cloudBytes+v.imageBytes+v.smallImageBytes+v.posterBytes+v.smallPosterBytes,0),samples:results.filter(v=>v.id==='scene_028_capture_083')},null,2));
