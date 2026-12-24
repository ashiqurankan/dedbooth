/**
 * Who is in front, decided per body part instead of per person. That is what lets an arm pass behind someone while the
 * hand comes round onto their shoulder, or two people hug. Values run from 0 (far) to 1 (near the camera).
 */
export interface Parts {
  base: number;
  /** Middle of the shoulders, in frame widths. */ x: number;
  /** [x0, y0, x1, y1, radius, value, arm]: x in frame widths, y and radius in frame heights. Nearer ones win. arm: 1 or 2 for an arm that reaches out sideways, else 0. */ caps: number[][];
}
export interface Pt { x: number; y: number; z: number; visibility?: number }
export interface Reading { parts: Parts; /** Frame heights per metre: how big this person appears. */ size: number; noseY: number; /** A reaching hand has left the camera's view. */ cut: boolean }
export const BEHIND = .1, REACHER = .3, BODY = .4, ARM = .75, HAND = 1;
/** Remembered between frames so a part does not flicker between front and back. One per arm. */
export interface Arm { reach: boolean; fwd: boolean; far: boolean }
export const newArms = (): [Arm, Arm] => [{ reach: false, fwd: false, far: false }, { reach: false, fwd: false, far: false }];
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });

/** lm: MediaPipe pose landmarks (0..1 of the frame). wm: the same in metres, z growing away from the camera. */
export function read(lm: Pt[], wm: Pt[], aspect: number, arms: [Arm, Arm]): Reading | null {
  const seen = (i: number) => lm[i].visibility ?? 1; if (lm.length < 25 || Math.min(seen(11), seen(12)) < .4) return null;
  const size = sizeOf(lm, wm, aspect); if (!(size > .02)) return null;
  const sm = mid(wm[11], wm[12]), S = mid(lm[11], lm[12]), H = mid(lm[23], lm[24]), head = mid(lm[7], lm[8]), behind: number[][] = [], front: number[][] = [], hands: number[][] = []; let cut = false;
  for (const k of [0, 1] as const) {
    const s = 11 + k, e = 13 + k, w = 15 + k, a = arms[k]; if (seen(e) < .3) { a.reach = a.fwd = a.far = false; continue; }
    const hasHand = seen(w) >= .3, W = hasHand ? w : e, over = (on: boolean, v: number, enter: number, exit: number) => v > (on ? exit : enter);
    const side = wm[s].z - sm.z, depth = (wm[e].z + wm[W].z) / 2 - sm.z, hand = wm[W].z - sm.z, out = Math.max(Math.abs(wm[W].x - sm.x), Math.abs(wm[e].x - sm.x) * 1.05);
    a.reach = over(a.reach, out, .36, .3);
    // Turned side-on, as in a hug: the arm on the camera's side goes in front, the other one behind.
    a.fwd = over(a.fwd, -depth, .17, .1) || (side < -.08 && over(a.fwd, -depth, .1, .06));
    a.far = !a.fwd && ((side > .08 && over(a.far, hand, .12, .07)) || over(a.far, hand, .32, .24));
    const S0 = lm[s], E = lm[e], P = lm[w], from = { x: S0.x + (E.x - S0.x) * .2, y: S0.y + (E.y - S0.y) * .2 }, r = .08 * size;
    if (a.fwd || a.reach || a.far) { const v = a.fwd ? ARM : BEHIND, to = a.fwd ? front : behind, g = a.fwd || a.far ? 0 : k + 1; to.push([from.x, from.y, E.x, E.y, r, v, g]); if (hasHand) to.push([E.x, E.y, P.x, P.y, r, v, g]); }
    // The hand of a forward arm ranks with that arm, so two arms that cross stay whole.
    if (hasHand && !a.far) { const t = mid(lm[17 + k], lm[19 + k]); const on = (f: number) => [P.x + (t.x - P.x) * f, P.y + (t.y - P.y) * f]; hands.push([...on(.45), ...on(1.7), .07 * size, a.fwd ? ARM : HAND, a.reach && !a.fwd ? k + 1 : 0]); }
    if (a.reach && (P.x < .015 || P.x > .985 || P.y < .01 || !hasHand)) cut = true;
  }
  // Someone reaching round the other person stands a little behind them. Their own body still hides their own far arm.
  const base = behind.length && !front.length ? REACHER : BODY;
  if (behind.length) behind.push([S.x, S.y, H.x, H.y, .19 * size, base, 0], [head.x, head.y, S.x, S.y, .12 * size, base, 0]);
  const caps = [...behind, ...front, ...hands].map(c => c.map(v => Math.round(v * 1e4) / 1e4));
  return { parts: { base, x: S.x, caps }, size, noseY: lm[0].y, cut };
}
/** Least-squares scale between the metric skeleton and the picture. Turning the head or body hardly changes it. */
function sizeOf(lm: Pt[], wm: Pt[], aspect: number) {
  const use = [0, 7, 8, 11, 12, 13, 14, 23, 24].filter(i => (lm[i].visibility ?? 1) > .5 && lm[i].y < 1.05); if (use.length < 4) return 0;
  const avg = (f: (i: number) => number) => use.reduce((s, i) => s + f(i), 0) / use.length, ax = avg(i => lm[i].x * aspect), ay = avg(i => lm[i].y), bx = avg(i => wm[i].x), by = avg(i => wm[i].y);
  let n = 0, d = 0; for (const i of use) { const x = wm[i].x - bx, y = wm[i].y - by; n += (lm[i].x * aspect - ax) * x + (lm[i].y - ay) * y; d += x * x + y * y; } return d > 1e-4 ? n / d : 0;
}

export const flat: Parts = { base: BODY, x: .5, caps: [] };
/** Accept only well-formed parts from the other person. */
export const cleanParts = (p: any): Parts => p && Number.isFinite(p.base) && Array.isArray(p.caps) ? { base: Math.min(1, Math.max(0, p.base)), x: Number.isFinite(p.x) ? p.x : .5, caps: p.caps.slice(0, 12).filter((c: any) => Array.isArray(c) && c.length === 7 && c.every(Number.isFinite)) } : flat;
/**
 * An arm goes behind the other person only once its hand has come round past their middle. Before that it is simply in
 * front of them, as when you put a hand on the nearer shoulder. `past` answers that for a hand at frame position x.
 */
export function settle(p: Parts, past: (x: number) => boolean): Parts {
  const round = [1, 2].map(k => { const h = p.caps.find(c => c[6] === k && c[5] === HAND); return !h || past((h[0] + h[2]) / 2); });
  const caps = p.caps.map(c => c[6] && !round[c[6] - 1] ? [...c.slice(0, 5), ARM, 0] : c);
  return { ...p, base: caps.some(c => c[5] === BEHIND) ? p.base : BODY, caps };
}
/** Paint the parts into a small map covering the camera frame. */
export function raster(p: Parts, aspect: number): { data: Uint8Array; w: number; h: number } {
  const w = 160, h = Math.max(32, Math.min(320, Math.round(160 / aspect))), data = new Uint8Array(w * h).fill(Math.round(p.base * 255));
  for (const [x0, y0, x1, y1, r, v] of [...p.caps].sort((a, b) => a[5] - b[5])) {
    const ax = x0 * aspect, dx = x1 * aspect - ax, dy = y1 - y0, len = dx * dx + dy * dy || 1e-9, val = Math.round(Math.min(1, Math.max(0, v)) * 255);
    const lo = (a: number, b: number, n: number, k: number) => Math.max(0, Math.floor((Math.min(a, b) - k) * n)), hi = (a: number, b: number, n: number, k: number) => Math.min(n - 1, Math.ceil((Math.max(a, b) + k) * n));
    for (let y = lo(y0, y1, h, r); y <= hi(y0, y1, h, r); y++) for (let x = lo(x0, x1, w, r / aspect); x <= hi(x0, x1, w, r / aspect); x++) {
      const px = (x + .5) / w * aspect - ax, py = (y + .5) / h - y0, t = Math.min(1, Math.max(0, (px * dx + py * dy) / len)), ex = px - t * dx, ey = py - t * dy, k = Math.min(1, (r - Math.hypot(ex, ey)) * h * .5 + .5); if (k > 0) data[y * w + x] += (val - data[y * w + x]) * k;
    }
  }
  return { data, w, h };
}
