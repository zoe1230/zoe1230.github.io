self.onmessage=async({data})=>{
 try{
  let buffer=data.buffer;
  // Some static hosts decode Content-Encoding themselves; only decompress gzip bytes.
  if(data.compressed && new Uint8Array(buffer)[0]===0x1f && new Uint8Array(buffer)[1]===0x8b){if(!self.DecompressionStream)throw Error('浏览器不支持压缩预览，请升级浏览器或加载完整点云。');buffer=await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();}
  // Byte-plane packing is lossless: reconstruct each original XYZRGB record.
  if(buffer.byteLength>=8 && new TextDecoder().decode(new Uint8Array(buffer,0,4))==='SMC2'){
    const count=new DataView(buffer).getUint32(4,true);
    if(count<1||count>120000||buffer.byteLength!==8+count*15)throw Error('压缩点云数据无效');
    const header=new TextEncoder().encode(`ply\nformat binary_little_endian 1.0\nelement vertex ${count}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n`);
    const source=new Uint8Array(buffer),unpacked=new Uint8Array(header.length+count*15);unpacked.set(header);
    for(let field=0;field<15;field++)for(let i=0;i<count;i++)unpacked[header.length+i*15+field]=source[8+field*count+i];
    buffer=unpacked.buffer;
  }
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
