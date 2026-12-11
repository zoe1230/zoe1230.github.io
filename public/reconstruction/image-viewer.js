export function setupImageViewer() {
  const get = id => document.getElementById(id);
  const dialog = get('lightbox'), viewport = get('lightboxViewport'), image = get('lightboxImage');
  let scale = 1, fit = 1, x = 0, y = 0, fitted = true;
  let generation = 0;
  const pointers = new Map();
  function paint() {
    const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
    x = w <= viewport.clientWidth ? (viewport.clientWidth - w) / 2 : Math.min(0, Math.max(viewport.clientWidth - w, x));
    y = h <= viewport.clientHeight ? (viewport.clientHeight - h) / 2 : Math.min(0, Math.max(viewport.clientHeight - h, y));
    image.style.width = `${w}px`;
    image.style.height = `${h}px`;
    image.style.transform = `translate(${x}px,${y}px)`;
    get('zoomValue').textContent = `${Math.round(scale * 100)}%`;
    get('zoomOut').disabled = scale <= fit + .0001;
    get('zoomIn').disabled = scale >= Math.max(8, fit * 4) - .0001;
    viewport.classList.toggle('can-pan', w > viewport.clientWidth + 1 || h > viewport.clientHeight + 1);
  }
  function reset() {
    if (!dialog.open || !image.naturalWidth) return;
    fit = Math.min(viewport.clientWidth / image.naturalWidth, viewport.clientHeight / image.naturalHeight, 1);
    scale = fit; x = y = 0; fitted = true; paint();
  }
  function zoom(next, cx = viewport.clientWidth / 2, cy = viewport.clientHeight / 2) {
    if (!image.naturalWidth) return;
    next = Math.max(fit, Math.min(Math.max(8, fit * 4), next));
    x = cx - (cx - x) * next / scale;
    y = cy - (cy - y) * next / scale;
    scale = next; fitted = Math.abs(scale - fit) < .0001; paint();
  }
  function point(e) {
    const rect = viewport.getBoundingClientRect();
    return {x: e.clientX - rect.left, y: e.clientY - rect.top};
  }
  image.onload = () => {
    if (fitted) reset();
    else {
      fit = Math.min(viewport.clientWidth / image.naturalWidth, viewport.clientHeight / image.naturalHeight, 1);
      scale = Math.max(fit, scale); paint();
    }
  };
  image.ondragstart = e => e.preventDefault();
  get('zoomIn').onclick = () => zoom(scale * 1.4);
  get('zoomOut').onclick = () => zoom(scale / 1.4);
  get('fitImage').onclick = reset;
  viewport.addEventListener('wheel', e => {
    e.preventDefault();
    const p = point(e), delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? viewport.clientHeight : 1);
    zoom(scale * Math.exp(-Math.max(-200, Math.min(200, delta)) * .002), p.x, p.y);
  }, {passive: false});
  viewport.ondblclick = e => {
    if (!fitted) reset();
    else { const p = point(e); zoom(Math.max(1, fit * 2), p.x, p.y); }
  };
  viewport.onpointerdown = e => {
    if (e.button !== 0) return;
    viewport.focus(); viewport.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, point(e)); viewport.classList.add('dragging');
  };
  viewport.onpointermove = e => {
    if (!pointers.has(e.pointerId)) return;
    const before = [...pointers.values()], previous = pointers.get(e.pointerId), next = point(e);
    pointers.set(e.pointerId, next);
    if (pointers.size === 2) {
      const after = [...pointers.values()];
      const distance = points => Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
      const oldCenter = {x: (before[0].x + before[1].x) / 2, y: (before[0].y + before[1].y) / 2};
      zoom(scale * distance(after) / Math.max(distance(before), 1), oldCenter.x, oldCenter.y);
      x += (after[0].x + after[1].x) / 2 - oldCenter.x;
      y += (after[0].y + after[1].y) / 2 - oldCenter.y;
    } else { x += next.x - previous.x; y += next.y - previous.y; }
    paint();
  };
  const release = e => { pointers.delete(e.pointerId); if (!pointers.size) viewport.classList.remove('dragging'); };
  viewport.onpointerup = viewport.onpointercancel = viewport.onlostpointercapture = release;
  viewport.onkeydown = e => {
    if (e.key === '+' || e.key === '=') zoom(scale * 1.4);
    else if (e.key === '-') zoom(scale / 1.4);
    else if (e.key === '0') reset();
    else if (e.key.startsWith('Arrow')) {
      if (e.key === 'ArrowLeft') x += 60;
      if (e.key === 'ArrowRight') x -= 60;
      if (e.key === 'ArrowUp') y += 60;
      if (e.key === 'ArrowDown') y -= 60;
      paint();
    } else return;
    e.preventDefault();
  };
  new ResizeObserver(() => {
    if (!dialog.open || !image.naturalWidth) return;
    if (fitted) reset();
    else {
      fit = Math.min(viewport.clientWidth / image.naturalWidth, viewport.clientHeight / image.naturalHeight, 1);
      zoom(scale);
    }
  }).observe(viewport);
  get('closeLightbox').onclick = () => dialog.close();
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
  dialog.onclose = () => { generation++; pointers.clear(); viewport.classList.remove('dragging'); };
  return (source, title) => {
    const token = ++generation;
    fitted = true; pointers.clear();
    image.src = source.currentSrc || source.src; image.alt = source.alt;
    get('lightboxTitle').textContent = title;
    dialog.showModal(); reset(); viewport.focus();
    const original = source.dataset.originalSrc;
    if (original && original !== source.src) {
      get('lightboxTitle').textContent = title + ' · Loading original…';
      const fullImage = new Image();
      fullImage.onload = () => {
        if (token !== generation || !dialog.open) return;
        if (!fitted && image.naturalWidth && fullImage.naturalWidth)
          scale *= image.naturalWidth / fullImage.naturalWidth;
        image.src = original; get('lightboxTitle').textContent = title;
      };
      fullImage.onerror = () => {
        if (token === generation && dialog.open)
          get('lightboxTitle').textContent = title + ' · Original unavailable; showing preview';
      };
      fullImage.src = original;
    }
  };
}
