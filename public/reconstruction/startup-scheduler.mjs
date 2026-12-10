export function yieldToBrowser() {
  return globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise(resolve => setTimeout(resolve, 0));
}

// A cancellable, debounced gate: no WebGL initialization while below the fold,
// collapsed, backgrounded, or waiting for the important reference image.
export class CloudStartGate {
  constructor(start, delay = 120) { this.start = start; this.delay = delay; this.timer = null; this.started = false; this.state = {}; }
  reset() { clearTimeout(this.timer); this.timer = null; this.started = false; this.state.imageReady = false; }
  update(patch) {
    Object.assign(this.state, patch); clearTimeout(this.timer); this.timer = null;
    if (this.started || !['near','open','visible','imageReady','ready'].every(key => this.state[key])) return;
    this.timer = setTimeout(() => { this.timer = null; this.started = true; this.start(); }, this.delay);
  }
  manual() { clearTimeout(this.timer); this.timer = null; this.started = true; }
  dispose() { clearTimeout(this.timer); this.timer = null; }
}
