// All scene image downloads share one abort scope, including the early first paint.
export function chooseImageSource(sources,width=innerWidth,dpr=devicePixelRatio||1){
 if(!sources.srcset)return sources.src;
 const target=(width<=700?width-48:width<=1800?(width-128)/2:856)*dpr;
 const options=sources.srcset.split(',').map(s=>s.trim().split(/\s+/)).map(([url,w])=>({url,width:parseInt(w,10)})).sort((a,b)=>a.width-b.width);
 return (options.find(o=>o.width>=target)||options.at(-1)).url;
}
export class SceneImages {
 constructor(fetcher=(url,options)=>fetch(url,options)){
  this.fetcher=fetcher;this.key=null;this.jobs=new Map();this.bindings=new Map();this.urls=new Map();
  this.onResize=()=>{clearTimeout(this.resizeTimer);this.resizeTimer=setTimeout(()=>{
   for(const [img,b] of this.bindings)if(b.sources.srcset&&chooseImageSource(b.sources)!==b.selected)
    this.load(img,b.sources,b.original,b.onReady,b.priority);
  },150);};
  globalThis.addEventListener?.('resize',this.onResize);
 }
 begin(key){
  if(this.key===key)return;
  clearTimeout(this.resizeTimer);this.controller?.abort();this.controller=new AbortController();this.key=key;this.jobs.clear();
  for(const img of this.bindings.keys()){img.onload=null;img.onerror=null;img.removeAttribute('srcset');img.removeAttribute('sizes');img.removeAttribute('src');}
  this.bindings.clear();for(const url of this.urls.values())URL.revokeObjectURL(url);this.urls.clear();
 }
 request(url,priority='auto'){
  if(!this.jobs.has(url)){
   const signal=this.controller.signal;
   const promise=this.fetcher(url,{signal,priority,cache:'force-cache'}).then(r=>{if(!r.ok)throw Error('Image HTTP '+r.status);return r.blob();}).then(b=>{signal.throwIfAborted();return b;});
   // Prefetch failures are consumed later by load's fallbacks.
   promise.catch(()=>{});this.jobs.set(url,promise);
  }
  return this.jobs.get(url);
 }
 async load(img,sources,original,onReady=()=>{},priority='auto'){
  const signal=this.controller.signal,stamp={sources,original,onReady,priority,selected:chooseImageSource(sources)};this.bindings.set(img,stamp);img.dataset.originalSrc=original;img.classList.remove('load-failed');
  const valid=()=>!signal.aborted&&this.bindings.get(img)===stamp;
  const candidates=[chooseImageSource(sources),...(sources.fallbacks||[])];
  for(const url of [...new Set(candidates)]){
   try{
    const blob=await this.request(url,priority);if(!valid())return;
    const objectUrl=URL.createObjectURL(blob),old=this.urls.get(img);this.urls.set(img,objectUrl);if(old)URL.revokeObjectURL(old);
    img.dataset.displaySrc=url;img.removeAttribute('srcset');img.removeAttribute('sizes');img.onload=null;img.onerror=null;img.src=objectUrl;
    if(img.decode)await img.decode();if(!valid())return;onReady(true);return;
   }catch(error){if(!valid()||error.name==='AbortError')return;}
  }
  if(valid()){img.classList.add('load-failed');onReady(false);}
 }
 dispose(){this.begin(null);this.controller?.abort();globalThis.removeEventListener?.('resize',this.onResize);}
}
