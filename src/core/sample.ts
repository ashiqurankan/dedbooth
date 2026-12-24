import { figureSvg } from '../ui/figures';
import { loadBg, loadImage } from './backgrounds';
import { measure, newBg, newLook, type Look } from './look';
import { renderPhoto, type Still } from './render';

/** A drawn stand-in with a real cut-out mask, so filter previews go through the same pipeline as photos. */
let made: Promise<Still[]> | null = null;
export const sampleLayers = () => (made ??= Promise.all(([0, 1] as const).map(async i => {
  const img = await loadImage('data:image/svg+xml,' + encodeURIComponent(figureSvg(i)));
  const cut = document.createElement('canvas'); cut.width = 640; cut.height = 480; const c = cut.getContext('2d', { willReadFrequently: true })!; c.drawImage(img, 137, 0, 366, 480);
  const d = c.getImageData(0, 0, 640, 480).data, mask = { data: new Uint8Array(640 * 480), w: 640, h: 480 }; for (let k = 0; k < mask.data.length; k++) mask.data[k] = d[k * 4 + 3];
  const frame = document.createElement('canvas'); frame.width = 640; frame.height = 480; const f = frame.getContext('2d')!; f.fillStyle = '#c9bfb0'; f.fillRect(0, 0, 640, 480); f.drawImage(cut, 0, 0);
  return { frame, mask };
})));
export async function sampleLook(p: Partial<Look>, two = true): Promise<{ look: Look; layers: Still[] }> {
  const layers = (await sampleLayers()).slice(0, two ? 2 : 1), look = { ...newLook(two), ...p };
  layers.forEach((l, i) => { const k = i ? 's1' : 's0'; look[k] = { ...look[k], flip: false, fit: measure(l.mask!.data, l.mask!.w, l.mask!.h, 4 / 3) }; });
  await loadBg(look.bg.id); return { look, layers };
}
const cache = new Map<string, string>(); let queue: Promise<unknown> = Promise.resolve();
/** Data URL of the sample scene with one filter. Rendered one at a time to keep the page smooth. */
export function filterThumb(id: string, bg = 'dusk'): Promise<string> {
  const key = id + bg, hit = cache.get(key); if (hit) return Promise.resolve(hit);
  const p = queue.then(async () => {
    const again = cache.get(key); if (again) return again;
    const { look, layers } = await sampleLook({ filter: id, bg: newBg(bg), preset: 'close' });
    const url = (await renderPhoto(look, layers, .37, 320, false)).toDataURL('image/jpeg', .85);
    cache.set(key, url); await new Promise(r => setTimeout(r)); return url;
  });
  queue = p.catch(() => { }); return p;
}
