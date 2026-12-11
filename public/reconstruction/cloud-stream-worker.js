// A single request, decoded in bounded blocks. Geometry work stays off the UI thread.
self.onmessage=async({data:{url,viewMatrix:m}})=>{
 let reader;
 try{
  if(!Array.isArray(m)||m.length!==12||!m.every(Number.isFinite))throw Error('Invalid view transform');
  const response=await fetch(url);
  if(!response.ok)throw Error('Point cloud unavailable ('+response.status+')');
  const total=Number(response.headers.get('Content-Length'))||0;
  if(total>8000000){await response.body.cancel();throw Error('Preview exceeds the size limit');}
  reader=response.body.getReader();let pending=new Uint8Array(0),received=0;
  async function take(length){
   while(pending.length<length){
    const {value,done}=await reader.read();if(done)throw Error('Incomplete point cloud data');
    received+=value.length;if(received>8000000)throw Error('Preview exceeds the size limit');
    const next=new Uint8Array(pending.length+value.length);next.set(pending);next.set(value,pending.length);pending=next;
    self.postMessage({type:'progress',received,total});
   }
   const result=pending.slice(0,length);pending=pending.subarray(length);return result;
  }
  const header=await take(8),count=new DataView(header.buffer).getUint32(4,true);
  if(new TextDecoder().decode(header.subarray(0,4))!=='SMS1'||count<1||count>120000)throw Error('Invalid point cloud header');
  const positions=new Float32Array(count*3),colors=new Uint8Array(count*3);let filled=0,blocks=0;
  while(filled<count){
   if(++blocks>20)throw Error('Invalid point cloud block count');
   const sizeBytes=await take(4),size=new DataView(sizeBytes.buffer).getUint32(0,true);
   if(size<18||size>2000000)throw Error('Invalid point cloud block size');
   const compressed=await take(size);
   const raw=await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
   if(raw.byteLength<8)throw Error('Incomplete point cloud block');
   const bytes=new Uint8Array(raw),n=new DataView(raw).getUint32(4,true);
   if(new TextDecoder().decode(bytes.subarray(0,4))!=='SMC2'||n<1||filled+n>count||raw.byteLength!==8+n*15)throw Error('Invalid point cloud block');
   const records=new Uint8Array(n*15),view=new DataView(records.buffer);
   for(let field=0;field<15;field++)for(let i=0;i<n;i++)records[i*15+field]=bytes[8+field*n+i];
   for(let i=0;i<n;i++){
    const o=i*15,x=view.getFloat32(o,true),y=view.getFloat32(o+4,true),z=view.getFloat32(o+8,true),out=(filled+i)*3;
    const xyz=[m[0]*x+m[1]*y+m[2]*z+m[3],m[4]*x+m[5]*y+m[6]*z+m[7],m[8]*x+m[9]*y+m[10]*z+m[11]];
    if(!xyz.every(Number.isFinite)||xyz[2]<=0)throw Error('Invalid point cloud coordinates');
    positions.set(xyz,out);colors.set(records.subarray(o+12,o+15),out);
   }
   filled+=n;
   if(filled<count){
    const p=positions.slice(0,filled*3),c=colors.slice(0,filled*3);
    self.postMessage({type:'partial',data:{positions:p,colors:c,count:filled}},[p.buffer,c.buffer]);
   }
  }
  if(pending.length||!(await reader.read()).done)throw Error('Unexpected trailing point cloud data');
  self.postMessage({type:'done',data:{positions,colors,count}},[positions.buffer,colors.buffer]);
 }catch(error){try{await reader?.cancel();}catch{}self.postMessage({type:'error',error:error.message||'Could not load the point cloud'});}
};
