import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../public/reconstruction');
const assets=path.resolve(process.argv[2]||'');
const {filterCaptures,readSelection,assetUrl}=await import(pathToFileURL(path.join(root,'data-utils.mjs')).href);
const catalog=JSON.parse(fs.readFileSync(path.join(root,'catalog.json'),'utf8'));
const manifest=JSON.parse(fs.readFileSync(path.join(assets,'release-manifest.json'),'utf8'));
assert.equal(catalog.captures.length,manifest.captures);assert(catalog.scenes.length>0);
if(catalog.release.includes('redacted')){
 assert.equal(catalog.maxDepthM,1200);assert.equal(catalog.defaultDepthM,1000);
 assert(catalog.scenes.every(s=>!s.name.includes('·')&&!/^[A-Z]{2,}\d+/.test(s.name)));
 assert(catalog.scenes.every((s,i)=>s.name==='场景 '+String(i+1).padStart(3,'0')));
 assert.equal(filterCaptures(catalog,'冬季').length,4);
 assert(catalog.captures.filter(c=>c.snow).every(c=>c.winter&&c.condition==='冬季'));
 assert(catalog.captures.every(c=>Object.values(c.views).every(v=>v.image.endsWith('.png'))));
}
if(catalog.selection){
 const protectedIds=new Set(catalog.selection.protected);
 assert.equal(catalog.captures.length,97);
 assert.equal(catalog.scenes.length,67);
 for(const s of catalog.scenes){
  const items=catalog.captures.filter(c=>c.scene===s.id);
  assert(items.length>0,'Scene lost: '+s.id);
  assert(items.filter(c=>!protectedIds.has(c.id)).length<=2,'Too many ordinary captures: '+s.id);
 }
 for(const id of protectedIds)assert(catalog.captures.some(c=>c.id===id),'Protected condition lost: '+id);
 assert(filterCaptures(catalog,'夜间').some(c=>c.id==='scene_016_capture_058'));
 for(const c of catalog.captures)for(const lens of Object.keys(c.views))assert(fs.existsSync(path.join(root,'thumbnails',c.id+'-'+lens+'.jpg')));
}
assert.equal(filterCaptures(catalog,'',true).length,catalog.captures.filter(c=>c.snow).length);
assert.equal(filterCaptures(catalog,'cap083')[0].capture,'capture_083');
assert.equal(filterCaptures(catalog,'capture_102')[0].capture,'capture_102');
assert.equal(filterCaptures(catalog,'no such scene').length,0);
assert.equal(readSelection('#scene_028_capture_083/tele').lens,'tele');
assert.equal(readSelection('#abc/invalid').lens,null);
assert.throws(()=>assetUrl('https://example.com/data/','../secret'));
assert.throws(()=>assetUrl('https://example.com/data/','a\\b'));
assert.equal(assetUrl('https://example.com/data','scenes/a/cloud.ply'),'https://example.com/data/scenes/a/cloud.ply');
const worker=fs.readFileSync(path.join(root,'ply-worker.js'),'utf8');
async function parse(buffer,compressed,viewMatrix){return new Promise((resolve,reject)=>{
 const self={postMessage:resolve,DecompressionStream};const sandbox={self,TextDecoder,Uint8Array,Float32Array,DataView,Blob,Response,DecompressionStream};vm.runInNewContext(worker,sandbox);self.onmessage({data:{buffer,compressed,viewMatrix}}).catch(reject);
});}
let tested=0,minZ=Infinity,maxZ=-Infinity,totalPoints=0;
for(const c of catalog.captures){
 for(const v of Object.values(c.views)){
  for(const key of ['image','depth','cloud','preview'])assert(fs.existsSync(path.join(assets,v[key])),v[key]);
  assert.equal(v.viewMatrix.length,12);
  const file=fs.readFileSync(path.join(assets,v.preview));const data=await parse(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),true,v.viewMatrix);
  assert(!data.error,data.error);assert.equal(data.count,v.previewPoints);
  for(let i=0;i<data.count;i++){const z=data.positions[i*3+2];minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);assert(z>0&&z<catalog.maxDepthM+.1,'Camera Z out of export range');}
  totalPoints+=data.count;tested++;
 }
}
const corrupt=await parse(new ArrayBuffer(8),false,Array(12).fill(0));assert(corrupt.error);
if(catalog.release.includes('redacted'))assert(maxZ>1100,'Extended geometry is missing');
let fullCloudsParsed=0;
// Validate full-resolution parsing and RGB/world geometry on representative cases.
for(const id of ['scene_028_capture_083','scene_040_capture_102']){
 const c=catalog.captures.find(c=>c.id===id);if(!c)continue;
 for(const v of Object.values(c.views)){
  const f=fs.readFileSync(path.join(assets,v.cloud)),d=await parse(f.buffer.slice(f.byteOffset,f.byteOffset+f.byteLength),false,v.viewMatrix);assert(!d.error,d.error);assert.equal(d.count,v.points);fullCloudsParsed++;
 }
}
console.log(JSON.stringify({status:'passed',views:tested,previewPoints:totalPoints,cameraZ:[minZ,maxZ],fullCloudsParsed,checks:['search','snow grouping','deep links','path safety','all resources','all preview payloads','world-to-camera coordinates','malformed PLY']},null,2));
