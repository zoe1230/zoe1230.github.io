// Keep decoded clouds, not GPU objects. Bound both memory and entry count.
export class CloudCache {
  constructor(maxBytes = 48 * 1024 * 1024, maxEntries = 12) {
    this.maxBytes = maxBytes; this.maxEntries = maxEntries; this.bytes = 0; this.items = new Map();
  }
  get(key) {
    const entry = this.items.get(key);
    if (!entry) return null;
    this.items.delete(key); this.items.set(key, entry); return entry.data;
  }
  set(key, data) {
    const previous = this.items.get(key);
    if (previous) { this.bytes -= previous.bytes; this.items.delete(key); }
    const bytes = data.positions.byteLength + data.colors.byteLength;
    if (bytes > this.maxBytes) return;
    this.items.set(key, {data, bytes}); this.bytes += bytes;
    while (this.bytes > this.maxBytes || this.items.size > this.maxEntries) {
      const oldest = this.items.keys().next().value;
      this.bytes -= this.items.get(oldest).bytes; this.items.delete(oldest);
    }
  }
}
const cache = new CloudCache();
function key(url, viewMatrix) { return url + '|' + JSON.stringify(viewMatrix); }
export function cachedCloud(url, viewMatrix) { return cache.get(key(url, viewMatrix)); }
export function storeCloud(url, viewMatrix, data) { cache.set(key(url,viewMatrix),data); }
export function decodeCloud(buffer, compressed, viewMatrix, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./ply-worker.js?v=4', import.meta.url));
    const timeout = setTimeout(() => finish(Error('Point cloud decoding timed out. Please retry.')), 30000);
    const abort = () => finish(new DOMException('Aborted', 'AbortError'));
    function finish(error, value) {
      clearTimeout(timeout); signal.removeEventListener('abort', abort); worker.terminate();
      error ? reject(error) : resolve(value);
    }
    worker.onmessage = e => e.data.error ? finish(Error(e.data.error)) : finish(null, e.data);
    worker.onerror = () => finish(Error('Could not decode the point cloud'));
    signal.addEventListener('abort', abort, {once:true});
    worker.postMessage({buffer, compressed, viewMatrix}, [buffer]);
    if (signal.aborted) abort();
  });
}
export async function getCloud(url, compressed, signal, progress, viewMatrix, dependencies = {}) {
  signal.throwIfAborted();
  const stored = cachedCloud(url, viewMatrix);
  if (stored) return stored;
  const response = await (dependencies.fetch || fetch)(url, {signal});
  if (!response.ok) throw Error('Point cloud unavailable (' + response.status + '). Please retry.');
  const limit = 64000000, total = Number(response.headers.get('Content-Length')) || 0;
  if (total > limit) { await response.body?.cancel(); throw Error('The point cloud exceeds the download size limit'); }
  const reader = response.body.getReader(), chunks = []; let received = 0;
  while (true) {
    const {done, value} = await reader.read(); if (done) break;
    received += value.length;
    if (received > limit) { await reader.cancel(); throw Error('The point cloud exceeds the download size limit'); }
    chunks.push(value); progress?.(received, total, 'download');
  }
  signal.throwIfAborted();
  const bytes = new Uint8Array(received); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  chunks.length = 0; progress?.(received, total, 'decode');
  const data = await (dependencies.decode || decodeCloud)(bytes.buffer, compressed, viewMatrix, signal);
  signal.throwIfAborted(); cache.set(key(url, viewMatrix), data); return data;
}
