import {SceneImages,chooseImageSource} from './scene-images.mjs';
import {assetUrl, readSelection, toEnglishCatalog} from './data-utils.mjs';
import {displayUrl, referenceSources, depthSources} from './image-sources.mjs';

// This tiny loader is inlined by the build. It can request the selected image
// while the main application is still downloading, including hash deep links.
try {
  const {config, catalog:sourceCatalog} = JSON.parse(document.getElementById('gallery-data').textContent);
  const catalog = toEnglishCatalog(sourceCatalog);
  if (config.release !== catalog.release || config.schemaVersion !== 1 || catalog.schemaVersion !== 1)
    throw Error('Bootstrap release mismatch');
  if (['localhost','127.0.0.1'].includes(location.hostname))
    config.assetBaseUrl = location.origin + '/__assets/releases/' + encodeURIComponent(config.release) + '/';
  const selected = readSelection(location.hash), lens = selected.lens || config.defaultLens;
  const capture = catalog.captures.find(c => c.id === (selected.id || config.defaultCapture)) ||
    catalog.captures.find(c => selected.id.startsWith(c.scene + '_')) ||
    catalog.captures.find(c => c.id === config.defaultCapture);
  if (!capture || !config.assetBaseUrl) throw Error('Bootstrap selection unavailable');
  const view = capture.views[lens], scene = catalog.scenes.find(s => s.id === capture.scene);
  const asset = path => {
    const url = new URL(assetUrl(config.assetBaseUrl, path)); url.searchParams.set('v', config.release); return url.href;
  };
  const original = asset(view.image), depth = asset(view.depth);
  const display = extension => displayUrl(location.href, config.release, capture.id, lens, extension);
  const sources = referenceSources(original, display('webp'), view.width, display('480.webp'));
  const depthDisplay = depthSources(depth, location.href, config.release, capture.id, lens);
  const connection = document.createElement('link');
  connection.rel = 'preconnect'; connection.href = new URL(original).origin; document.head.append(connection);
  const images = new SceneImages(); images.begin(capture.id+'/'+lens);
  images.request(chooseImageSource(sources),'high'); images.request(depthDisplay.src);
  window.reconstructionBoot = {config, catalog, images, paint() {
    const image = document.getElementById('image'), depthImage = document.getElementById('depth');
    document.getElementById('result').hidden = false;
    document.getElementById('sceneTitle').textContent = scene.name;
    for (const img of [image, depthImage]) { img.width = view.width || 880; img.height = view.height || 832; }
    image.alt = scene.name + ' · Reference image'; depthImage.alt = scene.name + ' · Depth map';
    images.load(image,sources,original,()=>{},'high');
    images.load(depthImage,depthDisplay,depth);
  }};
} catch (error) {
  // The main app retains its ordinary config/catalog path as a recovery path.
  console.warn('Early image loading unavailable:', error.message);
}
