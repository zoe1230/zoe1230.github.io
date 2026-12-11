import assert from 'node:assert/strict';
import {CloudCache, getCloud, cachedCloud} from '../../public/reconstruction/cloud-loader.mjs';

const data = n => ({positions:new Float32Array(n*3), colors:new Uint8Array(n*3), count:n});
const cache = new CloudCache(60, 2);
cache.set('a', data(2)); cache.set('b', data(2));
assert.equal(cache.get('a').count, 2);
cache.set('c', data(2));
assert.equal(cache.get('b'), null, 'Least recently viewed cloud should be evicted');
assert.equal(cache.bytes, 60);
cache.set('oversized', data(5));
assert.equal(cache.get('oversized'), null);

const matrix = [1,0,0,0,0,1,0,0,0,0,1,0], signal = new AbortController().signal;
const phases = []; let fetches = 0, decodes = 0;
const dependencies = {
  fetch: async () => { fetches++; return new Response(new Uint8Array(15), {headers:{'Content-Length':'15'}}); },
  decode: async () => { decodes++; return data(1); },
};
await getCloud('https://test.invalid/repeat.bin', false, signal, (_,__,phase) => phases.push(phase), matrix, dependencies);
await getCloud('https://test.invalid/repeat.bin', false, signal, null, matrix, dependencies);
assert.equal(fetches, 1, 'Revisiting a cached scene must not download again');
assert.equal(decodes, 1, 'Revisiting a cached scene must not decode again');
assert.deepEqual(phases, ['download','decode']);
await getCloud('https://test.invalid/repeat.bin', false, signal, null, [...matrix.slice(0,11),1], dependencies);
assert.equal(decodes, 2, 'Different camera transforms must not share decoded coordinates');

const aborted = new AbortController(); aborted.abort();
await assert.rejects(getCloud('https://test.invalid/repeat.bin', false, aborted.signal, null, matrix, dependencies), {name:'AbortError'});
const switched = new AbortController();
await assert.rejects(getCloud('https://test.invalid/switched.bin', false, switched.signal, null, matrix, {
  ...dependencies, decode: async () => { switched.abort(); return data(1); },
}), {name:'AbortError'});
assert.equal(cachedCloud('https://test.invalid/switched.bin', matrix), null, 'An aborted scene must not populate the cache');

await assert.rejects(getCloud('https://test.invalid/missing.bin', false, signal, null, matrix, {
  ...dependencies, fetch: async () => new Response('', {status:404}),
}), /404/);
let cancelled = false;
await assert.rejects(getCloud('https://test.invalid/too-large.bin', false, signal, null, matrix, {
  ...dependencies, fetch: async () => ({ok:true, headers:new Headers({'Content-Length':'64000001'}), body:{cancel:async()=>{cancelled=true;}}}),
}), /download size limit/);
assert(cancelled);
console.log('PASS: cache reuse/eviction, camera transforms, aborts, download limits and error handling');
