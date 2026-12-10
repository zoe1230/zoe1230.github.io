// Load only the settled viewport; abandon obsolete downloads during fast dragging.
export class ThumbnailLoader {
 constructor(strip,{fetcher=(url,options)=>fetch(url,options),limit=2,settle=100}={}){
  this.strip=strip;this.fetcher=fetcher;this.limit=limit;this.settle=settle;
  this.jobs=new Map();this.cache=new Map();this.urls=new Map();this.failed=new Set();this.images=[];this.dead=false;
  this.deferUntil=0;
  this.onScroll=()=>{this.deferUntil=Date.now()+this.settle;this.cancelOutside();this.schedule();};
  strip.addEventListener('scroll',this.onScroll,{passive:true});
  this.resize=typeof ResizeObserver==='function'?new ResizeObserver(()=>this.schedule()):null;this.resize?.observe(strip);
 }
 reset(){clearTimeout(this.timer);for(const job of this.jobs.values())job.abort();for(const url of this.urls.values())URL.revokeObjectURL(url);this.urls.clear();this.failed.clear();this.images=[];}
 refresh(){this.images=[...this.strip.querySelectorAll('img[data-src]')];this.deferUntil=Date.now()+this.settle;this.cancelOutside();this.schedule();}
 schedule(){clearTimeout(this.timer);if(!this.dead)this.timer=setTimeout(()=>this.pump(),Math.max(0,this.deferUntil-Date.now()));}
 candidates(){
  const left=this.strip.scrollLeft,right=left+this.strip.clientWidth;
  return this.images.filter(img=>{const b=img.parentElement;return b.offsetLeft+b.offsetWidth>left-100&&b.offsetLeft<right+100;})
   .sort((a,b)=>{const rank=i=>{const p=i.parentElement;return p.offsetLeft+p.offsetWidth>left&&p.offsetLeft<right?0:1;};return rank(a)-rank(b);});
 }
 cancelOutside(){const wanted=new Set(this.candidates());for(const [img,job] of this.jobs)if(!wanted.has(img)||job.url!==img.dataset.src)job.abort();}
 pump(){
  if(this.dead)return;this.cancelOutside();
  for(const img of this.candidates()){
   const url=img.dataset.src;if(img.dataset.loaded===url||this.jobs.has(img)||this.failed.has(url))continue;
   const cached=this.cache.get(url);
   if(cached){this.attach(img,url,cached);continue;}
   if(this.jobs.size>=this.limit)break;
   const controller=new AbortController();controller.url=url;this.jobs.set(img,controller);
   this.fetcher(url,{signal:controller.signal,priority:'low',cache:'force-cache'})
    .then(r=>{if(!r.ok)throw Error('Thumbnail HTTP '+r.status);return r.blob();})
    .then(blob=>{
     if(controller.signal.aborted||this.dead)return;
     this.cache.delete(url);this.cache.set(url,blob);
     while(this.cache.size>80)this.cache.delete(this.cache.keys().next().value);
     if(img.dataset.src===url&&this.images.includes(img))this.attach(img,url,blob);
    }).catch(error=>{if(error.name!=='AbortError'&&!controller.signal.aborted){this.failed.add(url);img.classList.add('load-failed');}})
    .finally(()=>{this.jobs.delete(img);this.schedule();});
  }
 }
 attach(img,url,blob){
  const old=this.urls.get(img);if(old)URL.revokeObjectURL(old);
  const objectUrl=URL.createObjectURL(blob);this.urls.set(img,objectUrl);
  img.loading='eager';img.src=objectUrl;img.dataset.loaded=url;img.classList.remove('load-failed');
 }
 dispose(){this.dead=true;this.reset();this.cache.clear();this.resize?.disconnect();this.strip.removeEventListener('scroll',this.onScroll);}
}
