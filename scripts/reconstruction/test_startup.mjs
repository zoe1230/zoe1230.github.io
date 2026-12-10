import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {CloudStartGate} from '../../public/reconstruction/startup-scheduler.mjs';
import {referenceSources,setReferenceImage} from '../../public/reconstruction/image-sources.mjs';

const original = 'https://zoe1230-reconstruction.oss-cn-hongkong.aliyuncs.com/reconstruction/image.png?v=release';
const sources = referenceSources(original, 'https://example.com/display.webp', 880, 'https://example.com/small.webp');
assert.equal(sources.src, 'https://example.com/display.webp');
assert(sources.srcset.includes('480w, ') && sources.srcset.endsWith('880w'));
assert.equal(new URL(sources.fallbacks[0]).searchParams.get('v'), 'release');
assert.equal(new URL(sources.fallbacks[0]).searchParams.get('x-oss-process'), 'image/resize,w_880,limit_1/format,webp/quality,q_80');
assert.equal(referenceSources('http://127.0.0.1:8896/image.png', 'local.webp').src, 'local.webp');
assert.equal(referenceSources('https://custom.example/image.png', null).src, 'https://custom.example/image.png');
function element() {
  return {dataset:{}, classList:{add(){}}, complete:false, naturalWidth:0,
    getAttribute(name){return this[name] || null;}, removeAttribute(name){delete this[name];}};
}
const img = element(), outcomes = [];
setReferenceImage(img, sources, original, ok => outcomes.push(ok));
img.onerror(); assert.equal(img.src, sources.fallbacks[0]); assert.equal(img.srcset, undefined);
img.onerror(); assert.equal(img.src, original); img.onerror(); assert.deepEqual(outcomes, [false]);
assert.equal(img.dataset.originalSrc, original, 'Original link must not contain processing parameters');

const pause = () => new Promise(resolve => setTimeout(resolve, 20));
let starts = 0; const gate = new CloudStartGate(() => starts++, 5);
gate.update({near:false, open:true, visible:true, imageReady:true, ready:true}); await pause(); assert.equal(starts,0);
gate.update({near:true}); gate.update({near:false}); await pause(); assert.equal(starts,0,'Scrolling away cancels scheduled work');
gate.update({near:true}); await pause(); assert.equal(starts,1);
gate.update({near:true}); await pause(); assert.equal(starts,1,'Only one automatic load per selection');
gate.reset(); gate.update({imageReady:false}); await pause(); assert.equal(starts,1);
gate.update({imageReady:true,open:false}); await pause(); assert.equal(starts,1);
gate.update({open:true,visible:false}); await pause(); assert.equal(starts,1);
gate.update({visible:true}); gate.reset(); await pause(); assert.equal(starts,1,'A scene switch cancels pending initialization');
gate.update({imageReady:true}); gate.manual(); await pause(); assert.equal(starts,1,'Manual load must not be duplicated'); gate.dispose();

const html = fs.readFileSync('public/reconstruction/index.html','utf8');
const data = html.match(/<script id="gallery-data" type="application\/json">([\s\S]*?)<\/script>/)[1];
const code = html.match(/<script id="gallery-data"[\s\S]*?<\/script>\s*<script>([\s\S]*?)<\/script>/)[1];
assert(!/<link[^>]+modulepreload[^>]+viewer\.bundle/.test(html),'Three.js must not preload before the pictures');
for (const url of [
  'https://zoe1230.github.io/reconstruction/',
  'https://zoe1230.github.io/reconstruction/#snow_20261208140844_20261208140844/wide',
  'http://127.0.0.1:8896/reconstruction/#scene_028_capture_083/tele',
]) {
  const nodes = new Map(['image','depth','result','sceneTitle'].map(id=>[id,element()]));
  nodes.set('gallery-data', {textContent:data}); const links = [];
  const context = {window:{}, location:new URL(url), URL, console,
    document:{getElementById:id=>nodes.get(id), createElement:element, head:{append:link=>links.push(link)}}};
  vm.runInNewContext(code, context);
  const boot = context.window.reconstructionBoot;
  assert(boot,'Early loader must initialize without fetching config/catalog'); boot.paint();
  const image = nodes.get('image'), depth = nodes.get('depth');
  const preload = links.find(link=>link.rel==='preload');
  assert.equal(preload.href,image.src); assert.equal(preload.imageSrcset || '',image.srcset || '');
  assert(image.width>0 && image.height>0,'Image space must be reserved before download');
  assert.equal(nodes.get('result').hidden,false);
  assert(depth.src.endsWith('depth.png?v=20261210-redacted-v2'));
  assert(!depth.src.includes('x-oss-process'), 'Depth must stay lossless');
  if (url.includes('snow_')) assert(image.src.includes('snow_20261208140844'));
  assert(image.src.includes('/quick/v2/'));
  assert.equal(new URL(image.src).origin,new URL(url).origin,'Reference display image must use the page connection');
  if (url.includes('127.0.0.1')) assert(depth.src.includes('/__assets/'));
}
console.log('PASS: static responsive images/OSS fallback, deferred WebGL gate, early deep-link images, reserved dimensions and lossless depth');
