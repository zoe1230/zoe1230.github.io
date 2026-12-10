// Sample exact XYZRGB records from the checksummed, redacted release.
import {gunzipSync} from 'node:zlib';
export function displayPoints(compressed) {
  const source=gunzipSync(compressed);
  const offset=source.indexOf('end_header\n')+11, header=source.subarray(0,offset).toString();
  const sourceCount=Number(header.match(/element vertex (\d+)/)?.[1]);
  if(offset<11 || !Number.isSafeInteger(sourceCount) || sourceCount<=0 || source.length!==offset+sourceCount*15) throw Error('Unexpected source layout');
  const count=Math.min(60000,sourceCount), body=Buffer.alloc(count*15);
  // Disjoint jittered strata avoid stripes without changing coordinates or colours.
  for(let i=0;i<count;i++) {
    const first=Math.floor(i*sourceCount/count),last=Math.floor((i+1)*sourceCount/count);
    let hash=(i+1)>>>0;hash=Math.imul(hash^(hash>>>16),0x7feb352d);hash=Math.imul(hash^(hash>>>15),0x846ca68b);hash=(hash^(hash>>>16))>>>0;
    const o=offset+(first+hash%(last-first))*15;source.copy(body,i*15,o,o+15);
  }
  return {count,body};
}
