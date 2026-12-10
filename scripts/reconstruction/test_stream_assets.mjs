import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {getStreamCloud} from '../../public/reconstruction/cloud-stream.mjs';
import {cachedCloud} from '../../public/reconstruction/cloud-loader.mjs';
const root='public/reconstruction', report=JSON.parse(fs.readFileSync(root+'/quick/stream-v1/manifest.json'));
const catalog=JSON.parse(fs.readFileSync(root+'/catalog.json'));assert.equal(report.release,catalog.release);
const assets=process.argv[2];
const release=assets && JSON.parse(fs.readFileSync(path.join(assets,'release-manifest.json')));
if(release)assert.equal(release.release,catalog.release);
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
  const view=allViews.find(v=>v.id===item.id&&v.lens===item.lens);assert(view);
  let originalBody,sourceOffset,sourceCount;
  if(assets){
    const original=fs.readFileSync(path.join(assets,view.preview));
    assert.equal(createHash('sha256').update(original).digest('hex'),item.sourcePreviewSha256);
    assert.equal(item.sourcePreviewSha256,release.files.find(f=>f.path===view.preview).sha256);
    originalBody=gunzipSync(original);sourceOffset=originalBody.indexOf('end_header\n')+11;
    sourceCount=(originalBody.length-sourceOffset)/15;assert.equal(item.points,Math.min(60000,sourceCount));
  }
  assert.equal(bytes.subarray(0,4).toString(),'SMS1');assert.equal(bytes.readUInt32LE(4),item.points);
  let offset=8,count=0,blockIndex=0;
  const bands=[[0],[10,5,15],[2,7,12,17],[4,9,14,19],[1,6,11,16],[3,8,13,18]];
  for(const block of item.blocks){
    const size=bytes.readUInt32LE(offset);offset+=4;assert.equal(size,block.bytes);
    const body=records(gunzipSync(bytes.subarray(offset,offset+size)));offset+=size;
    assert.equal(body.length/15,block.points);count+=block.points;
    if(assets){
      let record=0;
      for(let i=0;i<item.points;i++)if(bands[blockIndex].includes(i%20)){
        const first=Math.floor(i*sourceCount/item.points),last=Math.floor((i+1)*sourceCount/item.points);
        let matches=false;
        for(let j=first;j<last;j++)if(body.subarray(record*15,(record+1)*15).equals(originalBody.subarray(sourceOffset+j*15,sourceOffset+(j+1)*15)))matches=true;
        assert(matches,'Each stratum must retain exact original XYZRGB bytes');record++;
      }
      assert.equal(record,block.points);
    }
    blockIndex++;
  }
  assert.equal(count,item.points);assert.equal(offset,bytes.length);assert.equal(blockIndex,6);
  assert.equal(item.firstBytes,12+item.blocks[0].bytes);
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
console.log(JSON.stringify({status:'passed',views:report.views.length,originalBytesVerified:!!assets,firstBytes:sample.firstBytes,totalBytes:sample.bytes,simulatedBytesPerSecond:100000,firstPartialMs:Math.round(partial[0].ms),completeMs:Math.round(done.ms)}));
