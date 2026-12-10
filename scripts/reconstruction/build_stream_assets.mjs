// Independent gzip blocks allow the first scene-wide points to be shown before EOF.
import fs from 'node:fs/promises';
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
const site='public/reconstruction';
const source=JSON.parse(await fs.readFile(site+'/quick/v2/manifest.json','utf8'));
const output=site+'/quick/stream-v1';await fs.mkdir(output,{recursive:true});
const bands=[[0],[10,5,15],[2,7,12,17],[4,9,14,19],[1,6,11,16],[3,8,13,18]];
const views=[];
for(const view of source.views) {
  const stem=view.id+'-'+view.lens;
  if(!/^[A-Za-z0-9_-]+$/.test(stem))throw Error('Invalid identifier');
  const input=await fs.readFile(site+'/quick/v2/'+stem+'.cloud.gz'),raw=gunzipSync(input),count=raw.readUInt32LE(4);
  if(raw.subarray(0,4).toString()!=='SMC2'||raw.length!==8+count*15||count!==view.points)throw Error('Invalid source');
  const header=Buffer.alloc(8);header.write('SMS1');header.writeUInt32LE(count,4);
  const parts=[header],seen=new Uint8Array(count),blocks=[];
  for(const band of bands) {
    const indices=[];for(let i=0;i<count;i++)if(band.includes(i%20))indices.push(i);
    if(!indices.length)continue;
    const block=Buffer.alloc(8+indices.length*15);block.write('SMC2');block.writeUInt32LE(indices.length,4);
    for(let field=0;field<15;field++)for(let j=0;j<indices.length;j++)block[8+field*indices.length+j]=raw[8+field*count+indices[j]];
    for(const i of indices)seen[i]++;
    const compressed=gzipSync(block,{level:9}),prefix=Buffer.alloc(4);prefix.writeUInt32LE(compressed.length);
    parts.push(prefix,compressed);blocks.push({points:indices.length,bytes:compressed.length});
  }
  if(!seen.every(n=>n===1))throw Error('Lost or duplicated source index');
  const stream=Buffer.concat(parts);await fs.writeFile(output+'/'+stem+'.bin',stream);
  views.push({id:view.id,lens:view.lens,points:count,bytes:stream.length,firstBytes:12+blocks[0].bytes,blocks,
    sha256:createHash('sha256').update(stream).digest('hex'),sourceSha256:createHash('sha256').update(input).digest('hex')});
}
await fs.writeFile(output+'/manifest.json',JSON.stringify({version:1,release:source.release,format:'sms1-progressive-smc2',views},null,2)+'\n');
console.log(JSON.stringify({views:views.length,totalBytes:views.reduce((n,v)=>n+v.bytes,0),default:views.find(v=>v.id==='scene_028_capture_083'&&v.lens==='tele')},null,2));
