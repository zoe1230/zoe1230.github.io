export const QUICK_RELEASE = '20261210-redacted-v2';
export const IMAGE_SIZES = '(max-width: 700px) calc(100vw - 48px), (max-width: 1800px) calc((100vw - 128px) / 2), 856px';

export function quickUrl(pageUrl, release, captureId, lens, extension) {
  if (release !== QUICK_RELEASE) return null;
  return new URL(`quick/v1/${encodeURIComponent(captureId)}-${lens}.${extension}`, pageUrl).href;
}

export function displayUrl(pageUrl, release, captureId, lens, extension) {
  if (release !== QUICK_RELEASE) return null;
  return new URL(`quick/v2/${encodeURIComponent(captureId)}-${lens}.${extension}`, pageUrl).href;
}

export function referenceSources(original, fallback, width = 880, small = null) {
  const url = new URL(original);
  let processed = null;
  if (url.protocol === 'https:' && /\.oss-[a-z0-9-]+\.aliyuncs\.com$/.test(url.hostname)) {
    const variant = size => {
      const image = new URL(url);
      image.searchParams.set('x-oss-process', `image/resize,w_${size},limit_1/format,webp/quality,q_80`);
      return image.href;
    };
    const large = Math.min(width, 880), small = Math.min(480, large);
    processed = {src:variant(large), srcset:small < large ? `${variant(small)} ${small}w, ${variant(large)} ${large}w` : '',
      sizes:IMAGE_SIZES, fallbacks:[original]};
  }
  if (fallback) return {src:fallback,
    srcset:small && width > 480 ? `${small} 480w, ${fallback} ${Math.min(width,880)}w` : '',
    sizes:small ? IMAGE_SIZES : '', fallbacks:[processed?.src, original].filter(Boolean)};
  return processed || {src:original, srcset:'', sizes:'', fallbacks:[]};
}

// The same candidates are used by the early preload and the visible image.
export function setReferenceImage(img, sources, original, onReady = () => {}) {
  let fallbackIndex = 0;
  img.classList.remove?.('load-failed');
  img.dataset.originalSrc = original;
  img.onload = () => onReady(true);
  img.onerror = () => {
    const next = sources.fallbacks[fallbackIndex++];
    if (next) {
      img.removeAttribute('srcset'); img.removeAttribute('sizes'); img.src = next;
    } else {
      img.classList.add('load-failed'); onReady(false);
    }
  };
  if (sources.srcset) { img.sizes = sources.sizes; img.srcset = sources.srcset; }
  else { img.removeAttribute('srcset'); img.removeAttribute('sizes'); }
  if (img.getAttribute('src') !== sources.src) img.src = sources.src;
  if (img.complete && img.naturalWidth) onReady(true);
}
