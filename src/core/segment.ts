import type { ImageSegmenter as Seg } from '@mediapipe/tasks-vision';
import type { Mask } from './engine';

// Everything here runs on this device. Models and runtime are served from our own origin.
export const files = { wasmLoaderPath: '/wasm/vision_wasm_internal.js', wasmBinaryPath: '/wasm/vision_wasm_internal.wasm' };
// The runtime's loader passes itself through one global variable, so segmenters must start one at a time.
let line: Promise<unknown> = Promise.resolve();
export const inLine = <T,>(f: () => Promise<T>): Promise<T> => { const p = line.then(f); line = p.catch(() => { }); return p; };
const create = (model: string, mode: 'VIDEO' | 'IMAGE') => inLine(() => build(model, mode));
async function build(model: string, mode: 'VIDEO' | 'IMAGE'): Promise<Seg> {
  const { ImageSegmenter } = await import('@mediapipe/tasks-vision');
  // Inference on the CPU: the models are small, and it leaves the GPU to the compositor.
  return ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: `/models/${model}.tflite`, delegate: 'CPU' }, runningMode: mode, outputConfidenceMasks: true, outputCategoryMask: false });
}
const shut = (s: Seg) => { try { s.close(); } catch { /* already gone */ } };
export const shrink = (c: HTMLCanvasElement, src: CanvasImageSource, w: number, h: number, long: number) => {
  const k = long / Math.max(w, h), W = Math.round(w * k), H = Math.round(h * k); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  c.getContext('2d', { willReadFrequently: true })!.drawImage(src, 0, 0, W, H); return c;
};

/** How long live segmentation takes here, in ms per frame. Shown to the browser test. */
export const timing = { ms: 0 };
/** Follows one camera. Make one per person: each keeps its own memory of the previous frame. */
export class LiveSegmenter {
  mask: Mask | null = null; error = '';
  private seg: Seg | null = null; private c = document.createElement('canvas'); private last = -1; private ts = 0; private closed = false;
  private tries = 0;
  constructor() { this.start(); }
  private start() {
    create('selfie_segmenter', 'VIDEO').then(s => { if (this.closed) s.close(); else { this.seg = s; this.ts = 0; } }, () => {
      if (this.closed) return; if (++this.tries < 5) setTimeout(() => this.closed || this.start(), 800 * this.tries); else this.error = 'Background removal could not start in this browser.';
    });
  }
  /** The segmenter keeps its own graphics context. If the device takes that away it has to be rebuilt. */
  restart() { if (!this.seg) return; const s = this.seg; this.seg = null; shut(s); if (++this.tries < 8) this.start(); else this.error = 'Background removal stopped working. Reload the page to try again.'; }
  update(v: HTMLVideoElement): Mask | null {
    if (!this.seg || v.readyState < 2 || !v.videoWidth || v.currentTime === this.last) return this.mask;
    this.last = v.currentTime; this.ts = Math.max(this.ts + 1, performance.now());
    shrink(this.c, v, v.videoWidth, v.videoHeight, 320);
    const t0 = performance.now();
    try { this.seg.segmentForVideo(this.c, this.ts, r => {
      const m = r.confidenceMasks?.[r.confidenceMasks.length - 1]; if (!m) return;
      const f = m.getAsFloat32Array(), out = new Uint8Array(f.length), old = this.mask, keep = old && old.data.length === f.length;
      for (let i = 0; i < f.length; i++) { const n = f[i] * 255; out[i] = keep ? n * .72 + old.data[i] * .28 : n; }
      this.mask = mainPerson({ data: out, w: m.width, h: m.height });
    }); } catch { this.restart(); return this.mask; }
    timing.ms = timing.ms * .9 + (performance.now() - t0) * .1; document.documentElement.dataset.segMs = timing.ms.toFixed(1);
    return this.mask;
  }
  close() { this.closed = true; if (this.seg) shut(this.seg); this.seg = null; }
}

let still: Promise<Seg> | null = null;
/** Load the larger model used for the final photo. Call early so the first shot does not wait. */
export const warmStill = () => (still ??= create('selfie_multiclass_256x256', 'IMAGE').catch(e => { still = null; throw e; }));
/** Erase everyone but the largest figure, so people passing behind stay out of the picture. Edits in place. */
export function mainPerson(m: Mask): Mask {
  const G = 64, H = 48, on = new Uint8Array(G * H), id = new Int16Array(G * H), size = [0], stack: number[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < G; x++) on[y * G + x] = m.data[Math.floor((y + .5) / H * m.h) * m.w + Math.floor((x + .5) / G * m.w)] > 127 ? 1 : 0;
  for (let s = 0; s < on.length; s++) {
    if (!on[s] || id[s]) continue; const k = size.push(0) - 1; id[s] = k; stack.push(s);
    while (stack.length) { const c = stack.pop()!, x = c % G; size[k]++; for (const n of [x > 0 ? c - 1 : -1, x < G - 1 ? c + 1 : -1, c - G, c + G]) if (n >= 0 && n < on.length && on[n] && !id[n]) { id[n] = k; stack.push(n); } }
  }
  if (size.length < 3) return m; // nobody, or one figure
  const best = size.indexOf(Math.max(...size)), drop = new Uint8Array(G * H);
  // Erase cells that are nearer to another figure than to the main one.
  for (let y = 0; y < H; y++) for (let x = 0; x < G; x++) { let mine = 9, other = 9; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= G || Y >= H) continue; const v = id[Y * G + X], d = Math.max(Math.abs(i), Math.abs(j)); if (v === best) mine = Math.min(mine, d); else if (v) other = Math.min(other, d); } drop[y * G + x] = other < mine ? 1 : 0; }
  for (let y = 0; y < m.h; y++) { const r = Math.floor(y / m.h * H) * G; for (let x = 0; x < m.w; x++) if (drop[r + Math.floor(x / m.w * G)]) m.data[y * m.w + x] = 0; }
  return m;
}
/** The two models should roughly agree. If the sharper one lost most of the person, use the live mask. */
export function trust(sharp: Mask | null, live: Mask | null): boolean {
  if (!sharp) return false; if (!live) return true;
  let person = 0, kept = 0;
  for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) {
    const at = (m: Mask) => m.data[Math.floor((y + .5) / 48 * m.h) * m.w + Math.floor((x + .5) / 48 * m.w)] > 127;
    if (at(live)) { person++; if (at(sharp)) kept++; }
  }
  return person < 20 || kept > person * .8;
}
export const resetStill = () => { still = null; };
/** Slower, sharper cut-out (separates hair) for a captured frame. Falls back to the live mask. */
export async function segmentStill(src: HTMLCanvasElement, fallback: Mask | null): Promise<Mask | null> {
  try {
    const seg = await Promise.race([warmStill(), new Promise<never>((_, no) => setTimeout(() => no(new Error('slow')), 9000))]);
    let out: Mask | null = null;
    seg.segment(shrink(document.createElement('canvas'), src, src.width, src.height, 512), r => {
      const m = r.confidenceMasks?.[0]; if (!m) return; // class 0 is background
      out = { data: Uint8Array.from(m.getAsFloat32Array(), v => (1 - v) * 255), w: m.width, h: m.height };
    });
    if (out) mainPerson(out); return trust(out, fallback) ? out : fallback;
  } catch (e) { if ((e as Error).message !== 'slow') resetStill(); return fallback; }
}
