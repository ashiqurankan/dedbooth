import { getBg, loadBg, loadImage } from './backgrounds';
import { engine, outDims, type Mask } from './engine';
import type { Look } from './look';
import type { Parts } from './nearness';

/** One captured camera frame and the cut-out of the person in it. */
export interface Still { frame: HTMLCanvasElement; mask: Mask | null; near?: Parts | null }
export const toBlob = (c: HTMLCanvasElement, q = .93) => new Promise<Blob>((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('The picture could not be saved.')), 'image/jpeg', q));
export async function blobToCanvas(b: Blob) { const u = URL.createObjectURL(b); try { const i = await loadImage(u), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d')!.drawImage(i, 0, 0); return c; } finally { URL.revokeObjectURL(u); } }
/** Copy what the engine last drew. */
export function show(target: HTMLCanvasElement) { const s = engine().canvas; if (target.width !== s.width || target.height !== s.height) { target.width = s.width; target.height = s.height; } target.getContext('2d')!.drawImage(s, 0, 0); return target; }
export async function renderPhoto(look: Look, layers: (Still | null)[], seed: number, long: number, hq = true): Promise<HTMLCanvasElement> {
  await Promise.all([loadBg(look.bg.id), engine().ready()]);
  engine().render({ look, layers: layers.map(l => l && { src: l.frame, w: l.frame.width, h: l.frame.height, mask: l.mask, near: l.near }), ...outDims(look.aspect, long), seed, hq, bg: getBg });
  return show(document.createElement('canvas'));
}
