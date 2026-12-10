self.onmessage=async({data})=>{
 try{
  let buffer=data.buffer;
  if(data.compressed){if(!self.DecompressionStream)throw Error('浏览器不支持压缩预览，请升级浏览器或加载完整点云。');buffer=await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();}
  const prefix=new TextDecoder().decode(new Uint8Array(buffer,0,Math.min(buffer.byteLength,4096)));
  const end=prefix.indexOf('end_header\n');if(end<0)throw Error('点云文件头无效');
  const header=prefix.slice(0,end+11),count=Number(header.match(/element vertex (\d+)/)?.[1]);
  const props=[...header.matchAll(/property (\w+) (\w+)/g)].map(m=>m[1]+' '+m[2]).join(',');
  if(!header.includes('format binary_little_endian 1.0')||props!=='float x,float y,float z,uchar red,uchar green,uchar blue'||!Number.isInteger(count)||count<1||count>3000000||buffer.byteLength!==end+11+count*15)throw Error('点云格式或大小不符合当前展示版本');
  const m=data.viewMatrix;if(!Array.isArray(m)||m.length!==12||!m.every(Number.isFinite))throw Error('缺少正确的观察坐标信息');
  const positions=new Float32Array(count*3),colors=new Uint8Array(count*3);const d=new DataView(buffer);let valid=0;
  for(let i=0;i<count;i++){const o=end+11+i*15,wx=d.getFloat32(o,true),wy=d.getFloat32(o+4,true),wz=d.getFloat32(o+8,true);const x=m[0]*wx+m[1]*wy+m[2]*wz+m[3],y=m[4]*wx+m[5]*wy+m[6]*wz+m[7],z=m[8]*wx+m[9]*wy+m[10]*wz+m[11];if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z)||z<=0)continue;positions.set([x,y,z],valid*3);colors.set([d.getUint8(o+12),d.getUint8(o+13),d.getUint8(o+14)],valid*3);valid++;}
  if(!valid)throw Error('点云中没有有效点');
  self.postMessage({positions,colors,count:valid},[positions.buffer,colors.buffer]);
 }catch(e){self.postMessage({error:e.message});}
};
