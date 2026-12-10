import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
const assets=process.argv[2]; assert(assets,'Pass the redacted release directory');
const site='public/reconstruction', catalog=JSON.parse(fs.readFileSync(site+'/catalog.json'));
const report=JSON.parse(fs.readFileSync(site+'/quick/v2/manifest.json'));
const previous=JSON.parse(fs.readFileSync(site+'/quick/v1/manifest.json'));
assert.equal(report.release,catalog.release);
assert.equal(report.views.length,catalog.captures.reduce((n,c)=>n+Object.keys(c.views).length,0));
const worker=fs.readFileSync(site+'/ply-worker.js','utf8');
async function decode(bytes,matrix,compressed=true) {
  return new Promise(resolve=>{
    const self={postMessage:resolve,DecompressionStream};
    vm.runInNewContext(worker,{self,TextEncoder,TextDecoder,Uint8Array,Float32Array,DataView,Response,Blob,DecompressionStream});
    self.onmessage({data:{buffer:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),compressed,viewMatrix:matrix}});
  });
}
let before=0,after=0,points=0;
for(const entry of report.views) {
  const view=catalog.captures.find(c=>c.id===entry.id).views[entry.lens];
  const stem=site+'/quick/v2/'+entry.id+'-'+entry.lens;
  for(const [ext,size] of [['.webp',entry.imageBytes],['.480.webp',entry.smallImageBytes],['.poster.webp',entry.posterBytes],['.poster-mobile.webp',entry.smallPosterBytes]]) {
    const bytes=fs.readFileSync(stem+ext);
    assert.equal(bytes.length,size);assert.equal(bytes.subarray(0,4).toString(),'RIFF');assert.equal(bytes.subarray(8,12).toString(),'WEBP');
  }
  const cloud=fs.readFileSync(stem+'.cloud.gz'), packed=zlib.gunzipSync(cloud);
  const source=zlib.gunzipSync(fs.readFileSync(path.join(assets,view.preview))), offset=source.indexOf('end_header\n')+11;
  const sourceCount=(source.length-offset)/15,count=packed.readUInt32LE(4);
  assert.equal(packed.subarray(0,4).toString(),'SMC2');assert.equal(packed.length,8+count*15);
  assert.equal(count,Math.min(60000,sourceCount));assert.equal(count,entry.points);assert.equal(cloud.length,entry.cloudBytes);
  // Every byte must match an existing redacted source point; preserve float precision and colour.
  for(let i=0;i<count;i++) {
    const first=Math.floor(i*sourceCount/count),last=Math.floor((i+1)*sourceCount/count);
    let matches=0;
    for(let original=first;original<last;original++) {
      let same=true;
      for(let field=0;field<15;field++) if(packed[8+field*count+i]!==source[offset+original*15+field]) {same=false;break;}
      if(same) matches++;
    }
    assert(matches>0,'Each stratum must retain an exact original point');
  }
  const result=await decode(cloud,view.viewMatrix);
  assert(!result.error,result.error);assert.equal(result.count,count);
  if(entry.id==='scene_028_capture_083' && entry.lens==='tele') {
    const alreadyDecoded=await decode(packed,view.viewMatrix);
    assert(!alreadyDecoded.error,alreadyDecoded.error);
    assert.equal(alreadyDecoded.count,result.count,'HTTP-decoded gzip must not be decompressed twice');
    assert.deepEqual(alreadyDecoded.positions,result.positions);
    assert.deepEqual(alreadyDecoded.colors,result.colors);
  }
  for(let i=2;i<count*3;i+=3) assert(result.positions[i]>0 && result.positions[i]<catalog.maxDepthM+.1);
  const beforeEntry=previous.views.find(v=>v.id===entry.id&&v.lens===entry.lens);
  before+=beforeEntry.cloudBytes+entry.sourcePreviewBytes;after+=entry.cloudBytes;points+=count;
}
const identity=[1,0,0,0,0,1,0,0,0,0,1,0];
const broken=Buffer.alloc(8);broken.write('SMC2');broken.writeUInt32LE(100,4);
assert((await decode(zlib.gzipSync(broken),identity)).error,'Truncated payload must be rejected');
broken.writeUInt32LE(0xffffffff,4);
assert((await decode(zlib.gzipSync(broken),identity)).error,'Untrusted counts must not allocate memory');
assert(after<before*.45,'Automatic cloud payload should fall by more than 55% overall');
console.log(JSON.stringify({status:'passed',views:report.views.length,points,previousAutomaticBytes:before,newAutomaticBytes:after,reductionPercent:+((1-after/before)*100).toFixed(1)}));
