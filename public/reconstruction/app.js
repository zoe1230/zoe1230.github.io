import {SceneImages} from './scene-images.mjs';
import {ThumbnailLoader} from './thumbnail-loader.mjs';
import {setupImageViewer} from './image-viewer.js?v=8';
import {filterCaptures,readSelection,assetUrl,toEnglishCatalog} from './data-utils.mjs';
import {cachedCloud,getCloud} from './cloud-loader.mjs';
import {getStreamCloud} from './cloud-stream.mjs';
import {quickUrl,displayUrl,referenceSources,depthSources} from './image-sources.mjs';
import {CloudStartGate,yieldToBrowser} from './startup-scheduler.mjs';
import {startPerformanceDebug} from './performance-debug.mjs';
const $ = id => document.getElementById(id);
const debug = startPerformanceDebug();
const sceneImages = window.reconstructionBoot?.images || new SceneImages();
let catalog, config, sceneMap, current, lens = 'tele', matches = [], groups = [];
let viewer = null, viewerPromise = null, revision = 0, controller = null, timer;
const remembered = new Map();
let imageWaitTimer;
const thumbnails = new ThumbnailLoader($('sceneList'));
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
  if (c.winter || c.snow) return 'Winter';
  const id = /^\d{14}$/.test(c.capture)
    ? `${c.capture.slice(0,4)}-${c.capture.slice(4,6)}-${c.capture.slice(6,8)}`
    : c.capture.replace('capture_', 'Capture ');
  return [id, ['Flowering', 'Non-flowering'].includes(c.condition) ? '' : c.condition].filter(Boolean).join(' · ');
}
function records(scene) { return matches.filter(c => c.scene === scene); }
function preferred(scene) {
  const items = records(scene);
  return items.find(c => c.id === remembered.get(scene)) || items.find(c => !c.snow) || items[0];
}
function thumbUrl(c) { return `thumbnails/v2/${encodeURIComponent(c.id)}-${lens}.webp?v=${encodeURIComponent(config.release)}`; }
function renderThumbnails() {
  thumbnails.reset();
  $('sceneList').replaceChildren(...groups.map(s => {
    const c = preferred(s.id), button = document.createElement('button');
    button.className = 'scene-thumb'; button.dataset.scene = s.id;
    button.title = s.name; button.setAttribute('aria-label', 'View ' + s.name);
    const img = document.createElement('img'); img.alt = s.name;
    img.width = 196; img.height = 136; img.loading = 'lazy'; img.decoding = 'async'; img.fetchPriority = 'low'; img.dataset.src = thumbUrl(c);
    // A failed navigation thumbnail must not trigger a megabyte-sized original.
    img.onerror = () => { img.onerror = null; img.classList.add('load-failed'); };
    button.append(img);
    if (records(s.id).some(r => r.snow)) {
      const snow = document.createElement('span'); snow.className = 'thumb-snow'; snow.textContent = 'Winter'; button.append(snow);
    }
    button.onclick = () => show(preferred(s.id));
    return button;
  }));
  thumbnails.refresh();
}
function revealThumbnail(button) {
  const strip = $('sceneList');
  if (button.offsetLeft < strip.scrollLeft) strip.scrollLeft = button.offsetLeft;
  else if (button.offsetLeft + button.offsetWidth > strip.scrollLeft + strip.clientWidth)
    strip.scrollLeft = button.offsetLeft + button.offsetWidth - strip.clientWidth;
}
function list() {
  if (!catalog) return;
  $('filterState').textContent = $('search').value.trim() || $('snow').checked ? ' · Filtered' : '';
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
  sceneImages.begin(c ? c.id + '/' + lens : 'empty');
  revision++; controller?.abort(); controller = null; viewer?.clear(); status('');
  current = c; $('result').hidden = !c; $('controls').disabled = true;
  $('cover').hidden = false; $('loadCloud').disabled = false;
  $('loadCloud').textContent = 'Explore in 3D'; $('loadFull').disabled = false;
  $('loadFull').textContent = 'Load full detail'; $('qualityLabel').textContent = 'Quick preview';
  for (const id of ['capture','wide','tele','prev','next']) $(id).disabled = !c;
  if (!c) { $('scenePosition').textContent = '0 / 0'; $('capture').replaceChildren(); $('position').textContent = ''; return; }
  remembered.set(c.scene, c.id);
  const scene = sceneMap.get(c.scene), view = c.views[lens], siblings = records(c.scene);
  const poster = $('cloudPoster'), posterUrl = displayAsset(c,lens,innerWidth <= 700 ? 'poster-mobile.webp' : 'poster.webp');
  poster.hidden = true; $('cloudPosterSmall').removeAttribute('srcset');
  if (posterUrl) {
    poster.alt = scene.name + ' · Point cloud preview';
    sceneImages.load(poster,{src:posterUrl},posterUrl,ok=>{poster.hidden=!ok;},'low');
  }
  $('sceneSelect').value = c.scene;
  $('scenePosition').textContent = `${groups.findIndex(s => s.id === c.scene) + 1} / ${groups.length}`;
  for (const button of $('sceneList').children) {
    const active = button.dataset.scene === c.scene;
    button.setAttribute('aria-current', String(active));
    if (active) {
      const img = button.querySelector('img'); img.dataset.src = thumbUrl(c);
      // Refresh the selected capture through the cancellable thumbnail queue.
      revealThumbnail(button);
    }
  }
  thumbnails.refresh();
  $('sceneTitle').textContent = scene.name;
  $('capture').replaceChildren(...siblings.map(r => new Option(caption(r), r.id)));
  $('capture').value = c.id;
  $('position').textContent = `${siblings.findIndex(r => r.id === c.id) + 1} / ${siblings.length}`;
  $('prev').disabled = $('next').disabled = siblings.length < 2;
  for (const side of ['wide','tele']) $(side).setAttribute('aria-pressed', String(lens === side));
  $('note').textContent = view.note || ''; $('note').hidden = !view.note;
  const ready = !!config.assetBaseUrl;
  for (const [id, path, label] of [['image',view.image,'Reference image'],['depth',view.depth,'Depth map']]) {
    const img = $(id); img.classList.remove('load-failed'); img.alt = scene.name + ' · ' + label;
    img.width = view.width || 880; img.height = view.height || 832;
    const original = ready ? asset(path) : '';
    img.dataset.originalSrc = original;
    if (id === 'image' && ready) {
      const selectedId = c.id, selectedLens = lens;
      sceneImages.load(img, referenceSources(original, displayAsset(c, lens, 'webp'), view.width, displayAsset(c,lens,'480.webp')), original, success => {
        if (current?.id !== selectedId || lens !== selectedLens) return;
        clearTimeout(imageWaitTimer); cloudGate.update({imageReady:true});
        debug('reference-image-ready', {success, source:img.dataset.displaySrc});
      }, 'high');
      continue;
    }
    if (ready) sceneImages.load(img,depthSources(original,location.href,config.release,c.id,lens),original,ok=>{if(!ok)img.alt=label+' is currently unavailable';});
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
  if (!viewerPromise) viewerPromise = import('./viewer.bundle.js?v=3').then(async ({PointViewer}) => {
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
  if (full) $('loadFull').textContent = 'Loading…';
  status('Preparing 3D view…');
  let shown = false, activeViewer = null, pendingPartial = null, dataComplete = false;
  function progress(label) {
    return (received,total,phase) => {
      if (token !== revision) return;
      if (phase === 'decode') debug('cloud-download-ready', {quality:label, bytes:received});
      status(phase === 'decode' ? 'Preparing ' + label + '…' : 'Loading ' + label + ' ' +
        (total ? Math.round(received / total * 100) + '%' : (received / 1048576).toFixed(1) + ' MB'));
    };
  }
  function display(pv, data, quality, partial = false) {
    pv.setData(data); shown = true;
    debug('cloud-displayed', {quality, points:data.count, partial});
    $('cover').hidden = true; $('controls').disabled = false;
    $('loadFull').disabled = quality === 'Full detail';
    $('qualityLabel').textContent = quality;
    $('loadFull').textContent = quality === 'Full detail' ? 'Loaded ✓' : 'Load full detail';
    pv.setStyle($('colorMode').value, +$('pointSize').value, +$('zLimit').value);
    status(partial ? 'Adding detail…' : '');
  }
  try {
    const storedFull = cachedCloud(fullUrl, v.viewMatrix);
    const streamUrl = window.DecompressionStream && quickUrl && new URL(`quick/stream-v1/${encodeURIComponent(selected.id)}-${selectedLens}.bin`,location.href).href;
    const candidates = full || storedFull ? [[fullUrl,false,'Full detail']] : [
      [streamUrl,false,'Quick preview','stream'],
      [quickUrl,false,'Quick preview'],
      window.DecompressionStream ? [previewUrl,true,'Light preview'] : [fullUrl,false,'Full detail']
    ].filter(([url])=>url);
    let quality;
    const viewerReady = getViewer().then(pv => {
      activeViewer=pv;
      if(pendingPartial && !dataComplete && !signal.aborted && token===revision) display(pv,pendingPartial,'Quick preview',true);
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
    console.error(e); status(shown ? 'The preview is available. Select “Load full detail” to retry the remaining detail.' : (e.message || 'Could not load the point cloud. Please retry.'));
    if(shown && !full) {
      status('The preview is preserved; the remaining download was interrupted.');
      const retry=document.createElement('button');retry.className='outline';retry.textContent='Retry preview';retry.onclick=()=>load(false);
      $('cloudStatus').append(' ',retry);
    }
    $('loadCloud').disabled = false; $('loadFull').disabled = false; $('loadCloud').textContent = 'Retry loading';
    $('loadFull').textContent = full ? 'Retry full detail' : 'Load full detail';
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
  catch { toast('Fullscreen is unavailable in this browser. Click an image to enlarge it.'); }
}
$('fullscreen').onclick = () => fullscreen($('stage'));
$('expandImages').onclick = () => fullscreen($('comparison'));
$('exitCompare').onclick = () => document.exitFullscreen();
 document.addEventListener('fullscreenchange', () => $('exitCompare').hidden = document.fullscreenElement !== $('comparison'));
const openImage = setupImageViewer();
for (const id of ['image','depth']) $(id + 'Open').onclick = () => {
  if ($(id).getAttribute('src')) openImage($(id), id === 'image' ? 'Reference image' : 'Depth map');
};
window.addEventListener('hashchange', () => {
  if (!catalog) return;
  const selected = readSelection(location.hash), capture = catalog.captures.find(c => c.id === selected.id);
  if (!capture) { toast('This capture is not in the current collection. Keeping the current scene.'); if (current) show(current); return; }
  lens = selected.lens || lens; $('search').value = ''; $('snow').checked = false; current = capture; list();
});
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.target.closest('input,select,button,dialog,summary,#stage')) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); stepScene(1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); stepScene(-1); }
});
window.addEventListener('pagehide', () => { cloudGate.dispose(); clearTimeout(imageWaitTimer); stageObserver?.disconnect(); thumbnails.dispose(); sceneImages.dispose(); controller?.abort(); viewer?.dispose(); });
window.addEventListener('pageshow', event => { if(event.persisted) location.reload(); });
try {
  if (window.reconstructionBoot) {
    ({config,catalog} = window.reconstructionBoot);
  } else {
    const responses = await Promise.all([fetch('config.json',{cache:'no-cache'}), fetch('catalog.json',{cache:'no-cache'})]);
    if (responses.some(r => !r.ok)) throw Error('The scene catalog is unavailable. Please try again later.');
    [config,catalog] = await Promise.all(responses.map(r => r.json()));
    catalog = toEnglishCatalog(catalog);
  }
  if (config.schemaVersion !== 1 || catalog.schemaVersion !== 1 || config.release !== catalog.release) throw Error('The collection is being updated. Please refresh shortly.');
  if (config.assetBaseUrl) {
    const u = new URL(config.assetBaseUrl, location.href);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['127.0.0.1','localhost'].includes(u.hostname))) throw Error('Asset URLs must use HTTPS.');
    config.assetBaseUrl = u.href;
  } else { $('banner').textContent = 'The catalog is ready. Images and point clouds will be available shortly.'; $('banner').hidden = false; }
  sceneMap = new Map(catalog.scenes.map(s => [s.id,s]));
  const selected = readSelection(location.hash); lens = selected.lens || config.defaultLens;
  current = catalog.captures.find(c => c.id === (selected.id || config.defaultCapture));
  if (!current && selected.id) {
    current = catalog.captures.find(c => selected.id.startsWith(c.scene + '_')) || catalog.captures.find(c => c.id === config.defaultCapture);
    toast('This capture is not in the collection. Showing a representative capture.');
  }
  list();
} catch (e) { $('banner').textContent = e.message; $('banner').hidden = false; }
