import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {depthSources,referenceSources} from '../../public/reconstruction/image-sources.mjs';
const site=path.resolve(process.argv[2]||'public/reconstruction');
const {ThumbnailLoader}=await import(pathToFileURL(path.join(site,'thumbnail-loader.mjs')));
const {SceneImages,chooseImageSource}=await import(pathToFileURL(path.join(site,'scene-images.mjs')));
globalThis.innerWidth=1280;globalThis.devicePixelRatio=1;
const pause=()=>new Promise(r=>setTimeout(r,15));
function img(url,x=0){return {dataset:{src:url},parentElement:{offsetLeft:x,offsetWidth:108},classList:{add(){},remove(){}},removeAttribute(k){delete this[k];},decode(){return Promise.resolve();}};}
function network(){const calls=[];return {calls,fetcher:(url,{signal})=>new Promise((resolve,reject)=>{const item={url,signal,resolve:()=>resolve({ok:true,blob:()=>Promise.resolve(new Blob(['image']))})};calls.push(item);signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});})};}
const net=network(),images=Array.from({length:12},(_,i)=>img('thumb-'+i,i*118));
const strip={scrollLeft:0,clientWidth:350,querySelectorAll:()=>images,addEventListener(){},removeEventListener(){}};
const thumbs=new ThumbnailLoader(strip,{fetcher:net.fetcher,settle:5});thumbs.refresh();await pause();assert.equal(net.calls.length,2);
strip.scrollLeft=950;thumbs.onScroll();assert(net.calls.every(c=>c.signal.aborted),'Offscreen in-flight work must abort');await pause();
assert.equal(net.calls.length,4);assert(net.calls.slice(2).every(c=>+c.url.slice(6)>=8),'New viewport must outrank old queue');
net.calls[2].resolve();net.calls[3].resolve();await pause();assert(images[8].src.startsWith('blob:'));
thumbs.reset();assert(net.calls.slice(4).every(c=>c.signal.aborted),'Rebuilding lens/filter cancels in-flight thumbnails');thumbs.dispose();
const n=network(),group=new SceneImages(n.fetcher),a=img(''),b=img(''),poster=img('');let ready=0;
group.begin('A');group.load(a,{src:'a'},'a',()=>ready++);group.load(b,{src:'depth-a'},'depth-a');group.load(poster,{src:'poster-a'},'poster-a');
assert.equal(n.calls.length,3);group.begin('B');assert(n.calls.every(c=>c.signal.aborted),'All images from old scene must abort');
for(const c of n.calls)c.resolve();await pause();assert.equal(ready,0,'Cancelled scene must never report ready');assert.equal(a.src,undefined);
group.request('b','high');const load=group.load(a,{src:'b'},'original-b',()=>ready++);assert.equal(n.calls.length,4,'Bootstrap/app must reuse the same request');n.calls[3].resolve();await load;assert.equal(ready,1);assert.equal(a.dataset.originalSrc,'original-b');assert(a.src.startsWith('blob:'));
group.dispose();assert.equal(a.src,undefined);
// Missing or undecodable optimized depth must recover through the untouched PNG.
for(const failure of ['http','decode']){
 const calls=[],target=img('');let decoded=0,success=false;
 target.decode=async()=>{if(failure==='decode'&&decoded++===0)throw Error('Unsupported image');};
 const loader=new SceneImages(async(url,options)=>{calls.push({url,signal:options.signal});return {ok:!(failure==='http'&&calls.length===1),status:404,blob:async()=>new Blob(['depth'])};});
 loader.begin('depth-test');const original='https://assets.example/depth.png';
 await loader.load(target,depthSources(original,'https://site.example/reconstruction/','20261210-redacted-v2','scene_028_capture_083','tele'),original,ok=>success=ok);
 assert(success);assert.equal(calls.length,2);assert.equal(calls[1].url,original);
 assert.equal(target.dataset.originalSrc,original);assert.equal(target.dataset.displaySrc,original);
 assert.equal(calls[0].signal,calls[1].signal);loader.dispose();assert(calls.every(c=>c.signal.aborted));
}
assert.equal(chooseImageSource({src:'large',srcset:'small 480w, large 880w'},390,1),'small');
assert.equal(chooseImageSource({src:'large',srcset:'small 480w, large 880w'},390,3),'large');
// The current cancellable loader owns the reference-image fallback chain too.
{
 const calls=[],target=img(''),original='https://sample.oss-cn-hongkong.aliyuncs.com/image.png';let success=false;
 const loader=new SceneImages(async(url)=>{calls.push(url);return {ok:calls.length===3,status:404,blob:async()=>new Blob(['reference'])};});
 loader.begin('reference-test');await loader.load(target,referenceSources(original,'https://site.example/display.webp'),original,ok=>success=ok);
 assert(success);assert.equal(calls.length,3);assert(new URL(calls[1]).searchParams.has('x-oss-process'));assert.equal(calls[2],original);
 assert.equal(target.dataset.originalSrc,original);loader.dispose();
}
// Late decode from an earlier load must not overwrite/report a later selection.
const late=new SceneImages(async()=>({ok:true,blob:async()=>new Blob(['x'])}));let decode;const stale=img('');stale.decode=()=>new Promise(r=>decode=r);late.begin('old');let staleReady=0;
const old=late.load(stale,{src:'old'},'old',()=>staleReady++);await pause();late.begin('new');decode();await old;assert.equal(staleReady,0);late.dispose();
const manifest=JSON.parse(await fs.readFile(path.join(site,'thumbnails/v2/manifest.json'),'utf8'));
const catalog=JSON.parse(await fs.readFile(path.join(site,'catalog.json'),'utf8'));
assert.equal(manifest.views.length,catalog.captures.length*2);assert.equal(manifest.release,catalog.release);assert.equal(manifest.width,196);assert.equal(manifest.height,136);
for(const v of manifest.views)assert.equal((await fs.stat(path.join(site,'thumbnails/v2',v.file))).size,v.bytes);
const html=await fs.readFile(path.join(site,'index.html'),'utf8');
const preload=html.match(/rel="modulepreload" href="([^"]+)"/)[1];assert(html.includes('src="'+preload+'"'),'Preload/execution URLs must match');
console.log('PASS: viewport cancellation, bounded concurrency, lens reset, scene-wide abort, bootstrap reuse, stale decode, responsive selection and 194 navigation assets');
