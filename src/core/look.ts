import type { Params } from './filters';

/** Where the person sits inside their own camera frame. All values are 0..1 of that frame. */
export interface Fit { cx: number; headW: number; top: number; bottom: number; cropped: boolean; aspect: number }
export interface Subject { fit: Fit | null; dx: number; dy: number; scale: number; flip: boolean; filter: string; light: number }
export interface Bg { id: string; blur: number; zoom: number; x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }

/** The complete, serialisable recipe for a picture. Together mode syncs it key by key. */
export interface Look {
  aspect: string; bg: Bg; bg2: Bg | null; preset: string; front: 0 | 1;
  s0: Subject; s1: Subject;
  filter: string; amount: number; adjust: Params;
  match: number; shadow: number; edge: number;
  /** The step both people are on, and the print they chose. */
  flow?: string; layout?: string; /** The pose idea on show. */ idea?: string;
}

export const ASPECTS: Record<string, number> = { '4:3': 4 / 3, '3:4': 3 / 4, '1:1': 1, '16:9': 16 / 9, '9:16': 9 / 16, '3:2': 1.5, '4:5': .8 };
export const newSubject = (): Subject => ({ fit: null, dx: 0, dy: 0, scale: 1, flip: true, filter: 'none', light: 0 });
export const newBg = (id = 'camera'): Bg => ({ id, blur: id === 'camera' || isBackdrop(id) ? 0 : .18, zoom: 1, x: 0, y: 0 });
const isBackdrop = (id: string) => id.startsWith('d-');
export const newLook = (together = false): Look => ({
  aspect: '4:3', bg: newBg(together ? 'd-booth' : 'camera'), bg2: null, preset: together ? 'together' : 'solo', front: 1,
  s0: newSubject(), s1: newSubject(), filter: 'none', amount: 1, adjust: {},
  match: .6, shadow: .5, edge: .5,
});
export const uid = () => Math.random().toString(36).slice(2, 10);

/** head: head width as a fraction of picture height. top: top of the hair. ground: feet, for full figures. */
interface Slot { x: number; head: number; top: number; ground: number }
export interface Preset { id: string; name: string; hint: string; two: boolean; slots: [Slot, Slot] }
const sl = (x: number, head: number, top: number, ground = .95): Slot => ({ x, head, top, ground });
const twice = (s: Slot): [Slot, Slot] => [s, s];
export const PRESETS: Preset[] = [
  { id: 'solo', name: 'Centred', hint: 'Head and shoulders', two: false, slots: twice(sl(.5, .26, .16)) },
  { id: 'closeup', name: 'Close-up', hint: 'Fills the picture', two: false, slots: twice(sl(.5, .38, .08)) },
  { id: 'left', name: 'Off to the left', hint: 'Leaves room for the scene', two: false, slots: twice(sl(.32, .24, .2)) },
  { id: 'far', name: 'Full length', hint: 'Step back until your feet show', two: false, slots: twice(sl(.5, .1, .18)) },
  { id: 'together', name: 'Together', hint: 'Close enough to touch', two: true, slots: [sl(.34, .2, .24), sl(.66, .2, .24)] },
  { id: 'side', name: 'Side by side', hint: 'Shoulder to shoulder', two: true, slots: [sl(.31, .2, .24), sl(.69, .2, .24)] },
  { id: 'close', name: 'Close together', hint: 'Shoulders overlap', two: true, slots: [sl(.37, .23, .2), sl(.63, .23, .2)] },
  { id: 'cheek', name: 'Portrait', hint: 'Heads almost touching', two: true, slots: [sl(.38, .3, .13), sl(.63, .3, .15)] },
  { id: 'seated', name: 'Seated', hint: 'Lower in the scene', two: true, slots: [sl(.33, .17, .4), sl(.66, .17, .41)] },
  { id: 'full', name: 'Full length', hint: 'Both step back until feet show', two: true, slots: [sl(.38, .095, .2, .94), sl(.62, .095, .2, .94)] },
  { id: 'peek', name: 'One behind', hint: 'Back row and front row', two: true, slots: [sl(.42, .19, .14), sl(.6, .22, .32)] },
];
export const presetById = (id: string) => PRESETS.find(p => p.id === id) ?? PRESETS[0];

/**
 * Where a camera frame lands in the picture (0..1 of the picture, y down).
 * Scaling by head width is what makes two people from two cameras look the same distance away.
 */
export function placeSubject(s: Subject, slot: Slot, aspect: number, videoAspect: number): Rect {
  const f = s.fit;
  const va = videoAspect;
  if (!f) {
    const h = s.scale, w = h * va / aspect;
    return { x: slot.x + s.dx - w / 2, y: Math.max(1 - h, 1 - h + s.dy), w, h };
  }
  const head = slot.head * Math.min(1, aspect) * s.scale;
  const h = Math.min(6, Math.max(.15, head / Math.max(.02, f.headW * va)));
  const w = h * va / aspect;
  const cx = s.flip ? 1 - f.cx : f.cx;
  const x = slot.x + s.dx - cx * w;
  // Someone cut off by their own camera must run past the bottom edge, or they would float.
  const y = f.cropped ? Math.max(slot.top + s.dy - f.top * h, 1.015 - Math.min(1, f.bottom) * h) : slot.ground + s.dy - f.bottom * h;
  return { x, y, w, h };
}

/**
 * Cameras often show only head and shoulders. Rather than leave two people low in an empty scene, move the whole
 * picture closer until their heads reach the intended height. One factor for both keeps them the same size, and if
 * one of them still cannot reach that height, the other comes down to match.
 */
export function closeUp(look: Look, slots: [Slot, Slot], aspect: number, va: [number, number]): [Slot, Slot] {
  let z = 1, top = 0; const part: number[] = []; // part: how much picture height each person fills before moving closer
  ([look.s0, look.s1] as const).forEach((s, i) => { const f = s.fit; if (!f?.cropped || !va[i]) return; const h = slots[i].head * Math.min(1, aspect) / Math.max(.02, f.headW * va[i]); part[i] = Math.max(.2, Math.min(1, f.bottom) - f.top) * h; z = Math.max(z, (1.015 - slots[i].top) / part[i]); });
  z = Math.min(1.5, z); for (const p of part) if (p) top = Math.max(top, 1.015 - p * z);
  return slots.map(s => ({ ...s, head: s.head * z, top: Math.max(s.top, top), x: .5 + (s.x - .5) * z })) as [Slot, Slot];
}

/**
 * The person moved nearer to or further from their camera: keep them the same size in the picture, without
 * moving them sideways. `ratio` is their new apparent size over the old one, `now` a fresh measurement.
 */
export function resize(f: Fit, now: Fit, ratio: number, top: number): Fit {
  return { ...now, headW: Math.min(1, f.headW * ratio), cx: now.cx - (now.cx - f.cx) * ratio, top };
}

/** Measure a person mask (0..255): centre, head width, extent. Null when nobody is there. */
export function measure(m: Uint8Array | Uint8ClampedArray, w: number, h: number, aspect: number): Fit | null {
  const left = new Int32Array(h).fill(-1), width = new Float32Array(h);
  let top = -1, bottom = -1, area = 0;
  for (let y = 0; y < h; y++) {
    // Longest unbroken run, so a hand or a person further off does not count as width.
    let a = -1, b = -2, n = 0, from = -1;
    for (let x = 0; x <= w; x++) { if (x < w && m[y * w + x] > 127) { n++; if (from < 0) from = x; } else if (from >= 0) { if (x - from > b - a + 1) { a = from; b = x - 1; } from = -1; } }
    if (n < w * .02) continue;
    if (top < 0) top = y;
    bottom = y; left[y] = a; width[y] = b - a + 1; area += n;
  }
  if (top < 0 || area < w * h * .015) return null;
  // Walk down from the crown. The head ends where the outline narrows (a neck) or, with long hair
  // hiding the neck, where it suddenly widens past a steady width (shoulders).
  const span = bottom - top + 1, step = Math.max(2, Math.round(span * .05));
  let headW = 0, headY = top, steady = 0, end = 0;
  for (let y = top; y < top + span * .8; y++) {
    if (steady && width[y] > steady * 1.28) { headW = steady / 1.08; end = 2; break; }
    if (width[y] > headW) { headW = width[y]; headY = y; }
    else if (y - top > span * .06 && width[y] < headW * .82) { end = 1; break; }
    if (!steady && y - top > step * 2 && width[y] - width[y - step] < width[y] * .04) steady = width[y];
    else if (steady && width[y] < steady * 1.08) steady = Math.max(steady, width[y]);
  }
  if (!end) { headW = Math.max(...width) * .45; headY = Math.min(bottom, Math.round(top + span * .2)); }
  else if (end === 2) headY = Math.min(headY, top + Math.round(headW * .7));
  const cx = (left[headY] + width[headY] / 2) / w;
  return { cx, headW: Math.min(1, headW / w), top: top / h, bottom: (bottom + 1) / h, cropped: bottom >= h * .97 || span < headW * 5.5, aspect };
}
