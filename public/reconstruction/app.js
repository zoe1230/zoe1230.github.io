import {setupImageViewer} from './image-viewer.js?v=8';
import {filterCaptures,readSelection,assetUrl} from './data-utils.mjs';
import {cachedCloud,getCloud} from './cloud-loader.mjs';
import {getStreamCloud} from './cloud-stream.mjs';
import {quickUrl,displayUrl,referenceSources,setReferenceImage} from './image-sources.mjs';
import {CloudStartGate,yieldToBrowser} from './startup-scheduler.mjs';
import {startPerformanceDebug} from './performance-debug.mjs';
const $ = id => document.getElementById(id);
const debug = startPerformanceDebug();
let catalog, config, sceneMap, current, lens = 'tele', matches = [], groups = [];
let viewer = null, viewerPromise = null, revision = 0, controller = null, timer;
const remembered = new Map();
let thumbnailObserver = null, thumbnailGeneration = 0, imageWaitTimer;
const cloudGate = new CloudStartGate(() => { void load(false); });
const stageObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
  cloudGate.update({near:entries.some(entry => entry.isIntersecting)});
}, {rootMargin:navigator.connection?.saveData ? '80px 0px' : '480px 0px', threshold:0.01}) : null;
stageObserver?.observe($('stage'));
cloudGate.update({near:!stageObserver, visible:document.visibilityState !== 'hidden', open:$('cloudPanel').open});
function toast(text) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(timer); timer = setTimeout(() => $('toast').hidden = true, 3500);
}
function status(text) { $('cloudStatus').textContent = text; $('cloudStatus').hidden = !text; }
function asset(path) {
  const url = new URL(assetUrl(config.assetBaseUrl, path));
  url.searchParams.set('v', config.release);
  return url.href;
}
function quickAsset(capture, lens, extension) {
  return quickUrl(location.href, config.release, capture.id, lens, extension);
}
function displayAsset(capture, lens, extension) {
  return displayUrl(location.href, config.release, capture.id, lens, extension);
}
function caption(c) {
  if (c.winter || c.snow) return '冬季';
  const id = /^\d{14}$/.test(c.capture)
    ? `${c.capture.slice(0,4)}-${c.capture.slice(4,6)}-${c.capture.slice(6,8)}`
    : c.capture.replace('capture_', '采集 ');
  return [id, ['花期', '非花期'].includes(c.condition) ? '' : c.condition].filter(Boolean).join(' · ');
}
function records(scene) { return matches.filter(c => c.scene === scene); }
function preferred(scene) {
  const items = records(scene);
  return items.find(c => c.id === remembered.get(scene)) || items.find(c => !c.snow) || items[0];
}
function thumbUrl(c) { return `thumbnails/${encodeURIComponent(c.id)}-${lens}.jpg?v=${encodeURIComponent(config.release)}`; }
function renderThumbnails() {
  thumbnailObserver?.disconnect(); const generation = ++thumbnailGeneration;
  $('sceneList').replaceChildren(...groups.map(s => {
    const c = preferred(s.id), button = document.createElement('button');
    button.className = 'scene-thumb'; button.dataset.scene = s.id;
    button.title = s.name; button.setAttribute('aria-label', '查看场景：' + s.name);
    const img = document.createElement('img'); img.alt = s.name;
    img.width = 196; img.height = 136; img.loading = 'lazy'; img.decoding = 'async'; img.fetchPriority = 'low'; img.dataset.src = thumbUrl(c);
    // A failed navigation thumbnail must not trigger a megabyte-sized original.
    img.onerror = () => { img.onerror = null; img.classList.add('load-failed'); };
    button.append(img);
    if (records(s.id).some(r => r.snow)) {
      const snow = document.createElement('span'); snow.className = 'thumb-snow'; snow.textContent = '冬'; button.append(snow);
    }
    button.onclick = () => show(preferred(s.id));
    return button;
  }));
  requestAnimationFrame(() => {
    if (generation !== thumbnailGeneration) return;
    if (!('IntersectionObserver' in window)) {
      for (const img of $('sceneList').querySelectorAll('img')) img.src = img.dataset.src;
      return;
    }
    thumbnailObserver = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        entry.target.src = entry.target.dataset.src; thumbnailObserver.unobserve(entry.target);
      }
    }, {root:$('sceneList'), rootMargin:'0px 100px', threshold:0.01});
    for (const img of $('sceneList').querySelectorAll('img')) thumbnailObserver.observe(img);
  });
}
function revealThumbnail(button) {
  const strip = $('sceneList');
  if (button.offsetLeft < strip.scrollLeft) strip.scrollLeft = button.offsetLeft;
  else if (button.offsetLeft + button.offsetWidth > strip.scrollLeft + strip.clientWidth)
    strip.scrollLeft = button.offsetLeft + button.offsetWidth - strip.clientWidth;
}
function list() {
  if (!catalog) return;
  $('filterState').textContent = $('search').value.trim() || $('snow').checked ? ' · 已筛选' : '';
  matches = filterCaptures(catalog, $('search').value, $('snow').checked);
  const ids = new Set(matches.map(c => c.scene));
  groups = catalog.scenes.filter(s => ids.has(s.id));
  $('empty').hidden = groups.length > 0;
  $('sceneSelect').replaceChildren(...groups.map(s => new Option(s.name, s.id)));
  $('sceneSelect').disabled = groups.length === 0;
  $('prevScene').disabled = $('nextScene').disabled = groups.length < 2;
  renderThumbnails();
  show(matches.find(c => c.id === current?.id) || (groups[0] && preferred(groups[0].id)));
}
function show(c, writeHash = true) {
  cloudGate.reset(); clearTimeout(imageWaitTimer);
  revision++; controller?.abort(); controller = null; viewer?.clear(); status('');
  current = c; $('result').hidden = !c; $('controls').disabled = true;
  $('cover').hidden = false; $('loadCloud').disabled = false;
  $('loadCloud').textContent = '进入三维交互'; $('loadFull').disabled = false;
  $('loadFull').textContent = '加载完整细节'; $('qualityLabel').textContent = '快速预览';
  for (const id of ['capture','wide','tele','prev','next']) $(id).disabled = !c;
  if (!c) { $('scenePosition').textContent = '0 / 0'; $('capture').replaceChildren(); $('position').textContent = ''; return; }
  remembered.set(c.scene, c.id);
  const scene = sceneMap.get(c.scene), view = c.views[lens], siblings = records(c.scene);
  const poster = $('cloudPoster'), posterUrl = displayAsset(c,lens,'poster.webp');
  poster.hidden = true; poster.removeAttribute('src');
  const mobilePoster = displayAsset(c,lens,'poster-mobile.webp');
  if(mobilePoster) $('cloudPosterSmall').srcset=mobilePoster; else $('cloudPosterSmall').removeAttribute('srcset');
  poster.onload = () => { if (poster.getAttribute('src') === posterUrl) poster.hidden = false; };
  poster.onerror = () => { poster.hidden = true; };
  if (posterUrl) { poster.alt = scene.name + ' · 静态点云预览'; poster.src = posterUrl; }
  $('sceneSelect').value = c.scene;
  $('scenePosition').textContent = `${groups.findIndex(s => s.id === c.scene) + 1} / ${groups.length}`;
  for (const button of $('sceneList').children) {
    const active = button.dataset.scene === c.scene;
    button.setAttribute('aria-current', String(active));
    if (active) {
      const img = button.querySelector('img'); img.dataset.src = thumbUrl(c);
      if (img.hasAttribute('src')) img.src = img.dataset.src;
      revealThumbnail(button);
    }
  }
  $('sceneTitle').textContent = scene.name;
  $('capture').replaceChildren(...siblings.map(r => new Option(caption(r), r.id)));
  $('capture').value = c.id;
  $('position').textContent = `${siblings.findIndex(r => r.id === c.id) + 1} / ${siblings.length}`;
  $('prev').disabled = $('next').disabled = siblings.length < 2;
  for (const side of ['wide','tele']) $(side).setAttribute('aria-pressed', String(lens === side));
  $('note').textContent = view.note || ''; $('note').hidden = !view.note;
  const ready = !!config.assetBaseUrl;
  for (const [id, path, label] of [['image',view.image,'参考图像'],['depth',view.depth,'深度图']]) {
    const img = $(id); img.classList.remove('load-failed'); img.alt = scene.name + ' · ' + label;
    img.width = view.width || 880; img.height = view.height || 832;
    const original = ready ? asset(path) : '';
    img.dataset.originalSrc = original;
    if (id === 'image' && ready) {
      const selectedId = c.id, selectedLens = lens;
      setReferenceImage(img, referenceSources(original, displayAsset(c, lens, 'webp'), view.width, displayAsset(c,lens,'480.webp')), original, success => {
        if (current?.id !== selectedId || lens !== selectedLens) return;
        clearTimeout(imageWaitTimer); cloudGate.update({imageReady:true});
        debug('reference-image-ready', {success, source:img.currentSrc});
      });
      continue;
    }
    img.onerror = () => {
      if (original && img.src !== original) { img.src = original; return; }
      img.classList.add('load-failed'); img.alt = label + '暂时不可用';
    };
    if (ready) { if (img.getAttribute('src') !== original) img.src = original; }
    else img.removeAttribute('src');
  }
  $('download').removeAttribute('href'); if (ready) $('download').href = asset(view.cloud);
  $('download').setAttribute('aria-disabled', String(!ready)); $('loadCloud').disabled = !ready;
  $('zLimit').max = String(catalog.maxDepthM || 1200); $('zLimit').value = String(Math.min(1000, +$('zLimit').max));
  $('zValue').textContent = $('zLimit').value + ' m';
  if (writeHash) history.replaceState(null, '', '#' + c.id + '/' + lens);
  cloudGate.update({ready, open:$('cloudPanel').open, visible:document.visibilityState !== 'hidden'});
  // A broken/very slow image must not prevent an already-visible cloud forever.
  if (ready && !cloudGate.state.imageReady) imageWaitTimer = setTimeout(() => cloudGate.update({imageReady:true}), 1800);
  debug('scene-ready', {capture:c.id, lens});
}
function stepScene(n) {
  if (!current || !groups.length) return;
  const index = groups.findIndex(s => s.id === current.scene);
  show(preferred(groups[(index + n + groups.length) % groups.length].id));
}
function stepCapture(n) {
  if (!current) return;
  const items = records(current.scene), index = items.findIndex(c => c.id === current.id);
  show(items[(index + n + items.length) % items.length]);
}
async function getViewer() {
  if (!viewerPromise) viewerPromise = import('./viewer.bundle.js?v=2').then(async ({PointViewer}) => {
    await yieldToBrowser(); debug('webgl-start');
    viewer = new PointViewer($('canvas'), $('stage')); debug('webgl-ready'); return viewer;
  }).catch(e => { viewerPromise = null; throw e; });
  return viewerPromise;
}
async function load(full = false) {
  if (!current || !config.assetBaseUrl) return;
  debug('cloud-load-start', {full});
  cloudGate.manual();
  const token = ++revision; controller?.abort(); controller = new AbortController();
  const signal = controller.signal;
  const selected = current, selectedLens = lens, v = selected.views[selectedLens];
  const fullUrl = asset(v.cloud), previewUrl = asset(v.preview);
  const quickUrl = quickAsset(selected, selectedLens, 'bin');
  $('loadCloud').disabled = true; $('loadFull').disabled = true;
  if (full) $('loadFull').textContent = '正在加载…';
  status('准备三维视图…');
  let shown = false, activeViewer = null, pendingPartial = null, dataComplete = false;
  function progress(label) {
    return (received,total,phase) => {
      if (token !== revision) return;
      if (phase === 'decode') debug('cloud-download-ready', {quality:label, bytes:received});
      status(phase === 'decode' ? '正在准备' + label + '…' : '加载' + label + ' ' +
        (total ? Math.round(received / total * 100) + '%' : (received / 1048576).toFixed(1) + ' MB'));
    };
  }
  function display(pv, data, quality, partial = false) {
    pv.setData(data); shown = true;
    debug('cloud-displayed', {quality, points:data.count, partial});
    $('cover').hidden = true; $('controls').disabled = false;
    $('loadFull').disabled = quality === '完整细节';
    $('qualityLabel').textContent = quality;
    $('loadFull').textContent = quality === '完整细节' ? '已加载 ✓' : '加载完整细节';
    pv.setStyle($('colorMode').value, +$('pointSize').value, +$('zLimit').value);
    status(partial ? '正在补充细节…' : '');
  }
  try {
    const storedFull = cachedCloud(fullUrl, v.viewMatrix);
    const fastUrl = window.DecompressionStream && displayAsset(selected,selectedLens,'cloud.gz');
    const streamUrl = fastUrl && new URL(`quick/stream-v1/${encodeURIComponent(selected.id)}-${selectedLens}.bin`,location.href).href;
    const candidates = full || storedFull ? [[fullUrl,false,'完整细节']] : [
      [streamUrl,false,'快速预览','stream'],
      [fastUrl,true,'快速预览'], [quickUrl,false,'快速预览'],
      window.DecompressionStream ? [previewUrl,true,'轻量预览'] : [fullUrl,false,'完整细节']
    ].filter(([url])=>url);
    let quality;
    const viewerReady = getViewer().then(pv => {
      activeViewer=pv;
      if(pendingPartial && !dataComplete && !signal.aborted && token===revision) display(pv,pendingPartial,'快速预览',true);
      return pv;
    });
    // Only one successful tier is loaded. Higher detail requires an explicit click.
    const dataPromise = (async () => {
      let lastError;
      for (const [url,compressed,label,format] of candidates) {
        signal.throwIfAborted(); quality=label;
        try {
          const data = format==='stream' ? await getStreamCloud(url,signal,progress(label),v.viewMatrix,partial=>{
            if(token!==revision)return;
            pendingPartial=partial;
            if(activeViewer)display(activeViewer,partial,label,true);
          }) : await getCloud(url,compressed,signal,progress(label),v.viewMatrix);
          dataComplete=true;return data;
        }
        catch(error) { if(signal.aborted || pendingPartial) throw error; lastError=error; }
      }
      throw lastError;
    })();
    const [pv, data] = await Promise.all([viewerReady, dataPromise]);
    if (token !== revision) return;
    display(pv, data, quality);
  } catch (e) {
    if (token !== revision || e.name === 'AbortError') return;
    if (!shown) controller.abort();
    console.error(e); status(shown ? '预览已显示，更多细节暂未加载，可点击“加载完整细节”。' : (e.message || '点云加载失败，请重试。'));
    if(shown && !full) {
      status('已保留当前预览，后续数据加载中断。');
      const retry=document.createElement('button');retry.className='outline';retry.textContent='重试预览';retry.onclick=()=>load(false);
      $('cloudStatus').append(' ',retry);
    }
    $('loadCloud').disabled = false; $('loadFull').disabled = false; $('loadCloud').textContent = '重新加载';
    $('loadFull').textContent = full ? '重试完整细节' : '加载完整细节';
  }
}
$('search').oninput = list; $('snow').onchange = list;
$('clear').onclick = () => { $('search').value = ''; $('snow').checked = false; list(); };
$('sceneSelect').onchange = () => show(preferred($('sceneSelect').value));
$('capture').onchange = () => show(matches.find(c => c.id === $('capture').value));
for (const side of ['wide','tele']) $(side).onclick = () => {
  if (!current) return; lens = side; renderThumbnails(); show(current);
};
$('prevScene').onclick = () => stepScene(-1); $('nextScene').onclick = () => stepScene(1);
$('prev').onclick = () => stepCapture(-1); $('next').onclick = () => stepCapture(1);
$('loadCloud').onclick = () => load(false); $('loadFull').onclick = () => load(true);
for (const id of ['colorMode','pointSize','zLimit']) $(id).oninput = () => {
  $('zValue').textContent = $('zLimit').value + ' m'; viewer?.setStyle($('colorMode').value, +$('pointSize').value, +$('zLimit').value);
};
$('cameraView').onclick = () => viewer?.view('front'); $('obliqueView').onclick = () => viewer?.view('oblique');
$('resetView').onclick = () => viewer?.view('front');
$('cloudPanel').ontoggle = () => { cloudGate.update({open:$('cloudPanel').open}); if ($('cloudPanel').open) viewer?.resize(); };
document.addEventListener('visibilitychange', () => cloudGate.update({visible:document.visibilityState !== 'hidden'}));
async function fullscreen(element) {
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await element.requestFullscreen(); }
  catch { toast('当前浏览器不支持全屏，可点击图片放大。'); }
}
$('fullscreen').onclick = () => fullscreen($('stage'));
$('expandImages').onclick = () => fullscreen($('comparison'));
$('exitCompare').onclick = () => document.exitFullscreen();
 document.addEventListener('fullscreenchange', () => $('exitCompare').hidden = document.fullscreenElement !== $('comparison'));
const openImage = setupImageViewer();
for (const id of ['image','depth']) $(id + 'Open').onclick = () => {
  if ($(id).getAttribute('src')) openImage($(id), id === 'image' ? '参考图像' : '深度图');
};
window.addEventListener('hashchange', () => {
  if (!catalog) return;
  const selected = readSelection(location.hash), capture = catalog.captures.find(c => c.id === selected.id);
  if (!capture) { toast('该记录未纳入当前精选，显示当前场景。'); if (current) show(current); return; }
  lens = selected.lens || lens; $('search').value = ''; $('snow').checked = false; current = capture; list();
});
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.target.closest('input,select,button,dialog,summary,#stage')) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); stepScene(1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); stepScene(-1); }
});
window.addEventListener('pagehide', () => { cloudGate.dispose(); clearTimeout(imageWaitTimer); stageObserver?.disconnect(); thumbnailObserver?.disconnect(); controller?.abort(); viewer?.dispose(); });
try {
  if (window.reconstructionBoot) {
    ({config,catalog} = window.reconstructionBoot);
  } else {
    const responses = await Promise.all([fetch('config.json',{cache:'no-cache'}), fetch('catalog.json',{cache:'no-cache'})]);
    if (responses.some(r => !r.ok)) throw Error('场景目录暂时不可用，请稍后重试。');
    [config,catalog] = await Promise.all(responses.map(r => r.json()));
  }
  if (config.schemaVersion !== 1 || catalog.schemaVersion !== 1 || config.release !== catalog.release) throw Error('展示版本正在更新，请稍后刷新。');
  if (config.assetBaseUrl) {
    const u = new URL(config.assetBaseUrl, location.href);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['127.0.0.1','localhost'].includes(u.hostname))) throw Error('资源地址必须使用 HTTPS。');
    config.assetBaseUrl = u.href;
  } else { $('banner').textContent = '场景目录已就绪，在线图像与点云资源正在准备中。'; $('banner').hidden = false; }
  sceneMap = new Map(catalog.scenes.map(s => [s.id,s]));
  const selected = readSelection(location.hash); lens = selected.lens || config.defaultLens;
  current = catalog.captures.find(c => c.id === (selected.id || config.defaultCapture));
  if (!current && selected.id) {
    current = catalog.captures.find(c => selected.id.startsWith(c.scene + '_')) || catalog.captures.find(c => c.id === config.defaultCapture);
    toast('该采集未纳入精选，已显示代表记录。');
  }
  list();
} catch (e) { $('banner').textContent = e.message; $('banner').hidden = false; }
