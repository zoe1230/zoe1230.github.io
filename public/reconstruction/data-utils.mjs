// Presentation labels only: keep the published catalog, IDs and asset paths intact.
const conditions = {'花期':'Flowering','非花期':'Non-flowering','白天':'Daytime','夜间':'Night','绿叶':'Foliage','落叶':'Leaf-off','冬季':'Winter'};
const notes = {'本次采集的距离尺度待核验，适合查看形态。':'The distance scale for this capture has not been verified. Use it to inspect shape only.'};
export function toEnglishCatalog(catalog) {
  return {...catalog,
    scenes:catalog.scenes.map(s=>({...s,name:s.name.replace(/^场景\s*/, 'Scene ')})),
    captures:catalog.captures.map(c=>({...c,condition:conditions[c.condition]||c.condition,
      views:Object.fromEntries(Object.entries(c.views).map(([lens,v])=>[lens,{...v,note:notes[v.note]||v.note}]))})),
  };
}

export function filterCaptures(catalog, query = '', winter = false) {
  const q = query.trim().toLowerCase();
  const n = q.match(/^(?:(scene|cap(?:ture)?)[_ -]*)?0*(\d{1,3})$/);
  const scenes = new Map(catalog.scenes.map(s => [s.id,s]));
  return catalog.captures.filter(c => (!winter || c.winter || c.snow) && (!q || (n
    ? (n[1]!=='scene' && c.capture === 'capture_' + n[2].padStart(3,'0')) || ((!n[1]||n[1]==='scene') && c.scene === 'scene_' + n[2].padStart(3,'0'))
    : [c.capture,c.scene,scenes.get(c.scene)?.name,c.condition,(c.winter||c.snow)?'Winter 冬季':''].join(' ').toLowerCase().includes(q))));
}
export function readSelection(hash) {
  const [id,lens] = hash.replace(/^#/,'').split('/');
  return {id, lens:['wide','tele'].includes(lens)?lens:null};
}
export function assetUrl(base, path) {
  if (!base || !path || path.startsWith('/') || path.split('/').some(s=>s==='..') || /[\\?#]/.test(path)) throw new Error('Invalid asset path');
  const url = new URL(path.split('/').map(encodeURIComponent).join('/'), base.replace(/\/$/,'')+'/');
  if (!['http:','https:'].includes(url.protocol)) throw new Error('Unsupported asset URL');
  return url.href;
}
