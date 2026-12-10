import fs from 'node:fs';
import assert from 'node:assert/strict';
const site='public/reconstruction',catalog=JSON.parse(fs.readFileSync(site+'/catalog.json'));
const report=JSON.parse(fs.readFileSync(site+'/quick/v2/manifest.json'));
assert.equal(report.release,catalog.release);
assert.equal(report.views.length,catalog.captures.reduce((n,c)=>n+Object.keys(c.views).length,0));
let totalBytes=0;
const seen=new Set();
for(const entry of report.views){
  assert(catalog.captures.find(c=>c.id===entry.id)?.views[entry.lens]);
  const stem=site+'/quick/v2/'+entry.id+'-'+entry.lens;
  assert(!seen.has(stem));seen.add(stem);
  for(const [ext,size] of [['.webp',entry.imageBytes],['.480.webp',entry.smallImageBytes],['.poster.webp',entry.posterBytes],['.poster-mobile.webp',entry.smallPosterBytes]]){
    const bytes=fs.readFileSync(stem+ext);
    assert.equal(bytes.length,size);assert.equal(bytes.subarray(0,4).toString(),'RIFF');assert.equal(bytes.subarray(8,12).toString(),'WEBP');
    totalBytes+=size;
  }
}
assert(!fs.readdirSync(site+'/quick/v1').some(f=>f.endsWith('.webp')),'Obsolete v1 images must not be republished');
assert(!fs.readdirSync(site+'/quick/v2').some(f=>f.endsWith('.cloud.gz')),'Monolithic duplicate clouds must not be republished');
console.log(JSON.stringify({status:'passed',views:report.views.length,images:report.views.length*4,totalBytes}));
