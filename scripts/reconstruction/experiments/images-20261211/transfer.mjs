// HTTP transport-only benchmark. Not browser rendering or a production latency measurement.
import http from 'node:http';
import fs from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
const catalog=JSON.parse(await fs.readFile('public/reconstruction/catalog.json','utf8'));
const transfers=[],contents=new Map();let port;
let previousTick=performance.now();
const timer=setInterval(()=>{
 const now=performance.now();
 let budget=Math.max(1,Math.floor(160000*(now-previousTick)/1000)),remaining=transfers.length;previousTick=now;
 for(const t of [...transfers]){
  if(t.res.destroyed){transfers.splice(transfers.indexOf(t),1);remaining--;continue;}
  const n=Math.min(Math.floor(budget/Math.max(1,remaining--)),t.data.length-t.offset);
  t.res.write(t.data.subarray(t.offset,t.offset+n));t.offset+=n;budget-=n;
  if(t.offset===t.data.length){t.res.end();transfers.splice(transfers.indexOf(t),1);}
 }
},10);
const server=http.createServer((req,res)=>{
 const data=contents.get(req.url);if(!data){res.writeHead(404);res.end();return;}
 setTimeout(()=>{res.writeHead(200,{'Content-Length':data.length,'Cache-Control':'no-store'});transfers.push({res,data,offset:0});},120);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));port=server.address().port;
const results=[];
try{
 for(const id of ['scene_028_capture_083','scene_001_capture_001','scene_009_capture_037']){
  const view=catalog.captures.find(c=>c.id===id).views.tele;
  contents.set('/reference',await fs.readFile('public/reconstruction/quick/v2/'+id+'-tele.webp'));
  contents.set('/png',await fs.readFile('.local-assets/releases/20261210-redacted-v2/'+view.depth));
  contents.set('/webp',await fs.readFile('public/reconstruction/quick/depth-v1/'+id+'-tele.webp'));
  for(let trial=0;trial<3;trial++)for(const variant of trial%2?['webp','png']:['png','webp']){
   const start=performance.now(),load=async p=>{const response=await fetch('http://127.0.0.1:'+port+p);await response.arrayBuffer();return Math.round(performance.now()-start);};
   const [referenceMs,depthMs]=await Promise.all([load('/reference'),load('/'+variant)]);
   const result={id,trial,variant,referenceMs,depthMs,referenceBytes:contents.get('/reference').length,depthBytes:contents.get('/'+variant).length};
   results.push(result);console.log(JSON.stringify(result));
  }
 }
 await fs.writeFile('.local-assets/image-lab/transport.json',JSON.stringify({method:'Two concurrent HTTP downloads only; fair shared 160000 bytes/s, 120ms delay, no cache; excludes decode, browser scheduling, thumbnails, JS and point clouds',results},null,2));
}finally{clearInterval(timer);server.close();server.closeAllConnections();}
