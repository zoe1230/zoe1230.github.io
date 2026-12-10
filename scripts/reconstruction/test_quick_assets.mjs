import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import path from 'node:path';
const site = 'public/reconstruction', assets = process.argv[2];
assert(assets, 'Pass the existing release directory');
const catalog = JSON.parse(fs.readFileSync(path.join(site, 'catalog.json')));
const report = JSON.parse(fs.readFileSync(path.join(site, 'quick/v1/manifest.json')));
assert.equal(report.release, catalog.release);
assert.equal(report.views.length, 194);
const worker = fs.readFileSync(path.join(site, 'ply-worker.js'), 'utf8');
let oldBytes = 0, newBytes = 0, points = 0;
for (const capture of catalog.captures) for (const [lens, view] of Object.entries(capture.views)) {
  const stem = capture.id + '-' + lens;
  const quick = fs.readFileSync(path.join(site, 'quick/v1', stem + '.bin'));
  assert(quick.length < 200000);
  const source = zlib.gunzipSync(fs.readFileSync(path.join(assets, view.preview)));
  const sourceOffset = source.indexOf('end_header\n') + 11;
  const quickOffset = quick.indexOf('end_header\n') + 11;
  const originals = new Set();
  for (let i=sourceOffset; i<source.length; i+=15) originals.add(source.subarray(i,i+15).toString('hex'));
  for (let i=quickOffset; i<quick.length; i+=15) assert(originals.has(quick.subarray(i,i+15).toString('hex')), 'Preview must preserve exact source coordinates and color');
  const result = await new Promise(resolve => {
    const self = {postMessage:resolve};
    const context = {self, TextDecoder, Uint8Array, Float32Array, DataView};
    vm.runInNewContext(worker, context);
    self.onmessage({data:{buffer:quick.buffer.slice(quick.byteOffset,quick.byteOffset+quick.byteLength), compressed:false, viewMatrix:view.viewMatrix}});
  });
  assert(!result.error, result.error); assert(result.count <= 12000); points += result.count;
  for (let i=2; i<result.count*3; i+=3) assert(result.positions[i]>0 && result.positions[i]<catalog.maxDepthM+.1);
  const entry = report.views.find(v=>v.id===capture.id && v.lens===lens);
  assert.equal(result.count, entry.points);
  assert.equal(quick.length, entry.cloudBytes);
  oldBytes += entry.originalPreviewBytes;
  newBytes += quick.length;
}
assert(newBytes < oldBytes * .3, 'Fallback cloud must remain small');
console.log(JSON.stringify({status:'passed', views:report.views.length, points, oldBytes, newBytes, reductionPercent:+((1-newBytes/oldBytes)*100).toFixed(1)}));
