import fs from 'node:fs';
import assert from 'node:assert/strict';
import {toEnglishCatalog,filterCaptures,readSelection} from '../../public/reconstruction/data-utils.mjs';
const source=JSON.parse(fs.readFileSync('public/reconstruction/catalog.json','utf8'));
const before=JSON.stringify(source),english=toEnglishCatalog(source);
assert.equal(JSON.stringify(source),before,'Display translation must not mutate the published catalog');
assert.equal(english.release,source.release);
assert(english.scenes.every(s=>/^Scene \d{3}$/.test(s.name)));
assert.equal(english.captures.length,source.captures.length);
for(const [i,capture] of english.captures.entries()){
 assert.equal(capture.id,source.captures[i].id);assert.equal(capture.scene,source.captures[i].scene);
 assert(!/\p{Script=Han}/u.test(capture.condition||''));
 for(const [lens,view] of Object.entries(capture.views)){
  assert(!/\p{Script=Han}/u.test(view.note||''));
  const {note,...data}=view,{note:originalNote,...originalData}=source.captures[i].views[lens];
  assert.deepEqual(data,originalData,'Geometry and asset paths must not change');
 }
}
assert.deepEqual(filterCaptures(english,'winter').map(c=>c.id),source.captures.filter(c=>c.snow||c.winter).map(c=>c.id));
assert(filterCaptures(english,'night').some(c=>c.id==='scene_016_capture_058'));
assert(filterCaptures(english,'Scene 28').every(c=>c.scene==='scene_028'));
assert(filterCaptures(english,'Scene 28').length>0);
assert.equal(filterCaptures(english,'Capture 83')[0].capture,'capture_083');
assert.equal(readSelection('#scene_028_capture_083/tele').id,'scene_028_capture_083');
const html=fs.readFileSync('public/reconstruction/index.html','utf8');
assert(html.includes('<html lang="en">'));
assert(!/\p{Script=Han}/u.test(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'')),'Static UI must be English');
for(const file of ['index.md','blog.md','.vitepress/config.ts','.vitepress/theme/mermaidZoom.ts',
 ...['app.js','bootstrap.js','image-viewer.js','viewer.js','ply-worker.js','cloud-stream-worker.js','cloud-loader.mjs','cloud-stream.mjs'].map(f=>'public/reconstruction/'+f)]){
 assert(!/\p{Script=Han}/u.test(fs.readFileSync(file,'utf8')),'Untranslated interface: '+file);
}
console.log('PASS: English labels/search/errors, untouched source catalog/geometry/URLs, English document metadata');
