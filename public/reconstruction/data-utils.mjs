export function filterCaptures(catalog, query = '', winter = false) {
  const q = query.trim().toLowerCase();
  const n = q.match(/^(?:cap(?:ture)?[_ -]*)?0*(\d{1,3})$/);
  const scenes = new Map(catalog.scenes.map(s => [s.id,s]));
  return catalog.captures.filter(c => (!winter || c.winter || c.snow) && (!q || (n
    ? c.capture === 'capture_' + n[1].padStart(3,'0') || c.scene === 'scene_' + n[1].padStart(3,'0')
    : [c.capture,c.scene,scenes.get(c.scene)?.name,c.condition,(c.winter||c.snow)?'冬季':''].join(' ').toLowerCase().includes(q))));
}
export function readSelection(hash) {
  const [id,lens] = hash.replace(/^#/,'').split('/');
  return {id, lens:['wide','tele'].includes(lens)?lens:null};
}
export function assetUrl(base, path) {
  if (!base || !path || path.startsWith('/') || path.split('/').some(s=>s==='..') || /[\\?#]/.test(path)) throw new Error('资源路径无效');
  const url = new URL(path.split('/').map(encodeURIComponent).join('/'), base.replace(/\/$/,'')+'/');
  if (!['http:','https:'].includes(url.protocol)) throw new Error('不支持的资源地址');
  return url.href;
}
