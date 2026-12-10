import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {runtimeFiles,packageAssets,outputRoot} from './package_assets.mjs';
const files=await runtimeFiles();
for(const name of ['app.bundle.js','viewer.bundle.js','ply-worker.js','cloud-stream-worker.js','config.json','catalog.json','depth-scale.png','vendor/THREE-LICENSE.txt'])assert(files.has(name));
for(const name of ['app.js','bootstrap.js','vendor/three.module.js','quick/depth-v1/manifest.json','thumbnails/scene_028_capture_083-tele.jpg'])assert(!files.has(name));
// Check local HTML and CSS entry references against the actual packed output.
for(const [name,expression] of [['index.html',/(?:src|href)="([^"#]+)"/g],['gallery.css',/url\(([^)]+)\)/g]]){
 const text=await fs.readFile(path.join(outputRoot,name),'utf8');
 for(const match of text.matchAll(expression)){
  const url=match[1];if(/^(?:https?:|data:|\/)/.test(url))continue;
  assert(files.has(url.split(/[?#]/)[0]),'Missing entry dependency: '+url);
 }
}
assert(files.has('quick/v1/scene_028_capture_083-tele.bin'),'Legacy browser cloud fallback must remain');
console.log(JSON.stringify(await packageAssets({checkOnly:true})));
