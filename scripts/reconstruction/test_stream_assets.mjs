import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {getStreamCloud} from '../../public/reconstruction/cloud-stream.mjs';
import {cachedCloud} from '../../public/reconstruction/cloud-loader.mjs';
const root='public/reconstruction', report=JSON.parse(fs.readFileSync(root+'/quick/stream-v1/manifest.json'));
const catalog=JSON.parse(fs.readFileSync(root+'/catalog.json'));assert.equal(report.release,catalog.release);
const source=fs.readFileSync(root+'/cloud-stream-worker.js','utf8');
function records(packed){
  assert.equal(packed.subarray(0,4).toString(),'SMC2');const count=packed.readUInt32LE(4);
  assert.equal(packed.length,8+count*15);const body=Buffer.alloc(count*15);
  for(let f=0;f<15;f++)for(let i=0;i<count;i++)body[i*15+f]=packed[8+f*count+i];return body;
}
const allViews=catalog.captures.flatMap(c=>Object.entries(c.views).map(([lens,v])=>({id:c.id,lens,...v})));
assert.equal(report.views.length,allViews.length);
for(const item of report.views){
  const stem=item.id+'-'+item.lens,bytes=fs.readFileSync(root+'/quick/stream-v1/'+stem+'.bin');
  assert.equal(bytes.length,item.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),item.sha256);
  const original=fs.readFileSync(root+'/quick/v2/'+stem+'.cloud.gz');assert.equal(createHash('sha256').update(original).digest('hex'),item.sourceSha256);
  const originalBody=records(gunzipSync(original)),remaining=new Map();
  for(let i=0;i<originalBody.length;i+=15){const key=originalBody.subarray(i,i+15).toString('hex');remaining.set(key,(remaining.get(key)||0)+1);}
  assert.equal(bytes.subarray(0,4).toString(),'SMS1');assert.equal(bytes.readUInt32LE(4),item.points);
  let offset=8,count=0;
  for(const block of item.blocks){
    const size=bytes.readUInt32LE(offset);offset+=4;assert.equal(size,block.bytes);
    const body=records(gunzipSync(bytes.subarray(offset,offset+size)));offset+=size;
    assert.equal(body.length/15,block.points);count+=block.points;
    for(let i=0;i<body.length;i+=15){const key=body.subarray(i,i+15).toString('hex'),n=remaining.get(key)||0;assert(n>0,'Lost precision, changed colour, or duplicate point');if(n===1)remaining.delete(key);else remaining.set(key,n-1);}
  }
  assert.equal(count,item.points);assert.equal(offset,bytes.length);assert.equal(remaining.size,0);
}
const sample=report.views.find(v=>v.id==='scene_028_capture_083'&&v.lens==='tele');
const bytes=fs.readFileSync(root+'/quick/stream-v1/'+sample.id+'-'+sample.lens+'.bin');
const matrix=allViews.find(v=>v.id===sample.id&&v.lens===sample.lens).viewMatrix;
async function run(input,{slow=false}={}){
  const events=[],start=performance.now();let offset=0;
  const body=new ReadableStream({async pull(controller){
    if(offset===input.length){controller.close();return;}
    const end=Math.min(offset+16384,input.length);
    if(slow)await new Promise(resolve=>setTimeout(resolve,(end-offset)/100000*1000));
    controller.enqueue(new Uint8Array(input.subarray(offset,end)));offset=end;
  }});
  const self={postMessage(message){events.push({...message,ms:performance.now()-start});}};
  vm.runInNewContext(source,{self,fetch:async()=>new Response(body,{headers:{'Content-Length':input.length}}),Response,Blob,DecompressionStream,Uint8Array,Float32Array,DataView,TextDecoder});
  await self.onmessage({data:{url:'https://example.invalid/scene.bin',viewMatrix:matrix}});return events;
}
const events=await run(bytes,{slow:true}),partial=events.filter(e=>e.type==='partial'),done=events.find(e=>e.type==='done');
assert(done,events.find(e=>e.type==='error')?.error);assert.deepEqual(partial.map(e=>e.data.count),[3000,12000,24000,36000,48000]);assert.equal(done.data.count,60000);
assert(partial[0].ms<done.ms*.3,'First scene-wide preview must arrive well before full download');
for(let i=0;i<partial[0].data.count*3;i++)assert.equal(partial[0].data.positions[i],done.data.positions[i]);
for(const input of [bytes.subarray(0,bytes.length-30),Buffer.concat([bytes,Buffer.from([1])]),Buffer.from('INVALID!')])assert((await run(input)).some(e=>e.type==='error'),'Malformed streams must fail');
// Abort must terminate the worker and must never cache partial or late data.
const controller=new AbortController();let mock,terminated=false;
const job=getStreamCloud('https://example.invalid/aborted',controller.signal,null,matrix,()=>{}, {worker:()=>mock={postMessage(){},terminate(){terminated=true;}}});
controller.abort();await assert.rejects(job,{name:'AbortError'});assert(terminated);
mock.onmessage({data:{type:'done',data:done.data}});assert.equal(cachedCloud('https://example.invalid/aborted',matrix),null);
let retained=null;
const interrupted=getStreamCloud('https://example.invalid/interrupted',new AbortController().signal,null,matrix,data=>retained=data,{worker:()=>{
  const w={terminate(){},postMessage(){queueMicrotask(()=>{w.onmessage({data:{type:'partial',data:partial[0].data}});w.onmessage({data:{type:'error',error:'Connection interrupted'}});});}};return w;
}});
await assert.rejects(interrupted,/Connection interrupted/);assert.equal(retained.count,3000);
assert.equal(cachedCloud('https://example.invalid/interrupted',matrix),null,'Incomplete streams must not become complete cache entries');
let workers=0;
const dependencies={worker:()=>{workers++;const w={terminate(){},postMessage(){queueMicrotask(()=>w.onmessage({data:{type:'done',data:done.data}}));}};return w;}};
await getStreamCloud('https://example.invalid/cached',new AbortController().signal,null,matrix,()=>{},dependencies);
await getStreamCloud('https://example.invalid/cached',new AbortController().signal,null,matrix,()=>{},dependencies);assert.equal(workers,1);
console.log(JSON.stringify({status:'passed',views:report.views.length,firstBytes:sample.firstBytes,totalBytes:sample.bytes,simulatedBytesPerSecond:100000,firstPartialMs:Math.round(partial[0].ms),completeMs:Math.round(done.ms)}));
