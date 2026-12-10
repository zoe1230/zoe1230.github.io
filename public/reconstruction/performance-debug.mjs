// Opt-in diagnostics only. No analytics, persistence, or external reporting.
export function startPerformanceDebug() {
  if (!new URLSearchParams(location.search).has('perf')) return () => {};
  const observers = [];
  const log = (name, extra = {}) => console.debug('[reconstruction-perf]', JSON.stringify({name, ms:Math.round(performance.now()), ...extra}));
  for (const type of ['longtask','largest-contentful-paint']) {
    if (!PerformanceObserver.supportedEntryTypes?.includes(type)) continue;
    const observer = new PerformanceObserver(list => {
      for (const entry of list.getEntries()) log(type, {start:Math.round(entry.startTime), duration:Math.round(entry.duration)});
    });
    observer.observe({type, buffered:true}); observers.push(observer);
  }
  window.addEventListener('pagehide', () => observers.forEach(observer => observer.disconnect()), {once:true});
  log('app-start'); return log;
}
