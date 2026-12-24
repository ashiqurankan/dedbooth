import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { Rooms } from '../server/rooms.mjs';
import { FILTERS, KEYS, packParams } from '../src/core/filters';
import { closeUp, measure, newLook, newSubject, placeSubject, PRESETS, presetById, resize, type Fit } from '../src/core/look';
import { ARM, BEHIND, BODY, cleanParts, HAND, newArms, raster, read, REACHER, settle, type Pt } from '../src/core/nearness';
import { sceneGain } from '../src/core/engine-math';
import { mainPerson, trust } from '../src/core/segment';
import { arrange, joinNames, LAYOUTS } from '../src/core/print';

const sock = () => { const got: any[] = []; return { got, closed: false, send(s: string) { got.push(JSON.parse(s)); }, close() { this.closed = true; }, last(t: string) { return got.filter(m => m.t === t).pop(); } }; };
describe('rooms', () => {
  const setup = () => { let t = 1e6; const rooms = new Rooms({ now: () => t }), r = rooms.create(), h = sock(), g = sock(); const H = rooms.join(r.id, 'Ana', r.token, h), G = rooms.join(r.id, 'Bo', '', g); return { rooms, r, h, g, H, G, tick: (ms: number) => (t += ms) }; };
  it('seats the token holder as host and the next person as guest', () => { const { H, G } = setup(); expect([H.seat, G.seat]).toEqual([0, 1]); });
  it('never hands the host token to a guest', () => { const { r, g } = setup(); expect(JSON.stringify(g.got)).not.toContain(r.token); });
  it('refuses a third person', () => { const { rooms, r } = setup(); expect(rooms.join(r.id, 'X', '', sock()).error).toBe('full'); });
  it('puts a stranger who arrives before the host in the guest seat', () => { const rooms = new Rooms(), r = rooms.create(); expect(rooms.join(r.id, 'X', '', sock()).seat).toBe(1); });
  it('holds the seat for a dropped guest, then frees it', () => {
    const { rooms, r, g, G, tick } = setup(), tok = g.last('welcome').token; rooms.leave(G.room, 1, g);
    expect(rooms.join(r.id, 'X', '', sock()).error).toBe('full'); expect(rooms.join(r.id, 'Bo', tok, sock()).seat).toBe(1);
    const s = rooms.rooms.get(r.id).seats[1]; rooms.leave(G.room, 1, s.sock); tick(46e3); expect(rooms.join(r.id, 'Cy', '', sock()).seat).toBe(1);
  });
  it('shares allowed look keys only, and replays them to a returning guest', () => {
    const { rooms, r, h, g, H } = setup(); rooms.handle(H.room, 0, h, { t: 'patch', p: { filter: 'bw', seats: 'nope' } });
    expect(g.last('patch').p).toEqual({ filter: 'bw' }); const again = sock(); rooms.join(r.id, 'Bo', g.last('welcome').token, again); expect(again.last('welcome').look.filter).toBe('bw'); expect(g.closed).toBe(true);
  });
  it('gives both people the same start time and clamps abuse', () => { const { rooms, h, g, H } = setup(); rooms.handle(H.room, 0, h, { t: 'shoot', count: 9999, gap: 1, wait: 3000 }); expect(h.last('shoot')).toEqual(g.last('shoot')); expect(h.last('shoot').count).toBe(24); expect(h.last('shoot').at).toBe(1e6 + 3600); });
  it('expires empty rooms but not occupied ones', () => { const { rooms, r, h, g, H, G, tick } = setup(); tick(31 * 60e3); expect(rooms.exists(r.id)).toBe(true); rooms.leave(H.room, 0, h); rooms.leave(G.room, 1, g); tick(31 * 60e3); expect(rooms.exists(r.id)).toBe(false); });
});

/** A simple person: round head, neck, shoulders. */
const person = (w: number, h: number, cx: number, top: number, head: number, bottom = h) => { const m = new Uint8Array(w * h); for (let y = 0; y < bottom; y++) for (let x = 0; x < w; x++) { const dy = y - top - head * .65, dx = x - cx; if ((dx / (head / 2)) ** 2 + (dy / (head * .65)) ** 2 < 1 || (y > top + head * 1.2 && Math.abs(dx) < head * .22) || (y > top + head * 1.5 && Math.abs(dx) < head * 1.2)) m[y * w + x] = 255; } return m; };
describe('placing people', () => {
  it('finds the head, not the shoulders', () => { const f = measure(person(320, 240, 100, 40, 60), 320, 240, 4 / 3)!; expect(f.cx).toBeCloseTo(100 / 320, 1); expect(f.headW * 320).toBeGreaterThan(52); expect(f.headW * 320).toBeLessThan(68); expect(f.cropped).toBe(true); });
  it('finds the head when long hair hides the neck', () => { const m = person(320, 240, 160, 40, 60); for (let y = 80; y < 145; y++) for (let x = 128; x < 192; x++) m[y * 320 + x] = 255; const f = measure(m, 320, 240, 4 / 3)!; expect(f.headW * 320).toBeGreaterThan(50); expect(f.headW * 320).toBeLessThan(72); });
  it('treats a bust as cut off even if the mask stops short of the frame edge', () => expect(measure(person(320, 240, 160, 40, 60, 228), 320, 240, 4 / 3)!.cropped).toBe(true));
  it('returns nothing for an empty room', () => expect(measure(new Uint8Array(320 * 240), 320, 240, 4 / 3)).toBeNull());
  it('knows when the whole body is visible', () => expect(measure(person(320, 240, 160, 20, 26, 220), 320, 240, 4 / 3)!.cropped).toBe(false));
  const fit = (headW: number, cropped = true): Fit => ({ cx: .4, headW, top: .2, bottom: cropped ? 1 : .9, cropped, aspect: 16 / 9 });
  it('makes heads the same size whatever the distance to each camera', () => { const s = PRESETS.find(p => p.id === 'side')!.slots, sizes = [[.1, 0], [.25, 1]].map(([hw, i]) => placeSubject({ ...newSubject(), fit: fit(hw) }, s[i], 4 / 3, 16 / 9).w * hw); expect(sizes[0]).toBeCloseTo(sizes[1], 5); });
  it('never floats someone cut off by their camera', () => { for (const p of PRESETS) for (const a of [16 / 9, 1, 9 / 16]) for (const dy of [-1, 0, .5]) { const r = placeSubject({ ...newSubject(), dy, fit: fit(.3) }, p.slots[0], a, 16 / 9); expect(r.y + r.h).toBeGreaterThanOrEqual(1 - 1e-9); } });
  it('stands full figures on the ground line', () => { const s = PRESETS.find(p => p.id === 'full')!.slots[0], r = placeSubject({ ...newSubject(), fit: fit(.08, false) }, s, 4 / 3, 16 / 9); expect(r.y + .9 * r.h).toBeCloseTo(s.ground, 5); });
  it('mirrors around the person, so flipping does not move them', () => { const s = PRESETS[0].slots[0], c = (flip: boolean) => { const r = placeSubject({ ...newSubject(), flip, fit: fit(.2) }, s, 1, 16 / 9); return r.x + (flip ? .6 : .4) * r.w; }; expect(c(true)).toBeCloseTo(c(false), 6); });
});
/** A skeleton in metres, facing the camera, seen in a 16:9 frame at 0.5 frame heights per metre. Change joints to pose it. */
const skeleton = (move: Record<number, [number, number, number]> = {}) => {
  const j: Record<number, [number, number, number]> = { 0: [0, -.72, -.1], 7: [.07, -.72, 0], 8: [-.07, -.72, 0], 11: [.18, -.5, 0], 12: [-.18, -.5, 0], 13: [.22, -.22, 0], 14: [-.22, -.22, 0], 15: [.22, .02, -.05], 16: [-.22, .02, -.05], 23: [.1, 0, 0], 24: [-.1, 0, 0], ...move };
  j[17] ??= j[15].map((v, i) => v + (j[15][i] - j[13][i]) * .3) as any; j[19] ??= j[17]; j[18] ??= j[16].map((v, i) => v + (j[16][i] - j[14][i]) * .3) as any; j[20] ??= j[18];
  const wm: Pt[] = Array.from({ length: 33 }, (_, i) => { const [x, y, z] = j[i] ?? [0, -.7, 0]; return { x, y, z, visibility: 1 }; }); return { wm, lm: wm.map(p => ({ ...p, x: .5 + p.x * .5 / (16 / 9), y: .7 + p.y * .5 })) };
};
const pose = (m?: Parameters<typeof skeleton>[0], arms = newArms()) => { const s = skeleton(m); return read(s.lm, s.wm, 16 / 9, arms)!; };
const at = (p: Parameters<typeof raster>[0], x: number, y: number) => { const r = raster(p, 16 / 9); return r.data[Math.floor(y * r.h) * r.w + Math.floor(x * r.w)] / 255; };
describe('who is in front', () => {
  const reach = { 13: [.42, -.48, 0], 15: [.66, -.46, 0] } as const, X = (m: number) => .5 + m * .5 / (16 / 9), Y = (m: number) => .7 + m * .5;
  it('measures size whatever the pose', () => { expect(pose().size).toBeCloseTo(.5, 2); expect(pose(reach as any).size).toBeCloseTo(.5, 2); });
  it('leaves resting arms with the body', () => { const p = pose().parts; expect(p.base).toBe(BODY); expect(p.caps.some(c => c[5] === BEHIND)).toBe(false); });
  it('puts a sideways arm behind and its hand in front, once the hand is round', () => { const p = settle(pose(reach as any).parts, () => true); expect(p.base).toBe(REACHER); expect(at(p, X(.5), Y(-.47))).toBeCloseTo(BEHIND, 1); expect(at(p, X(.76), Y(-.45))).toBeCloseTo(HAND, 1); expect(at(p, X(0), Y(-.3))).toBeCloseTo(REACHER, 1); });
  it('keeps the whole arm in front until then', () => { const p = settle(pose(reach as any).parts, () => false); expect(p.base).toBe(BODY); expect(at(p, X(.5), Y(-.47))).toBeCloseTo(ARM, 1); });
  it('puts an arm stretched towards the camera in front', () => { const p = pose({ 13: [.3, -.4, -.25], 15: [.3, -.4, -.5] }).parts; expect(p.caps.some(c => c[5] === ARM)).toBe(true); expect(p.caps.some(c => c[5] === BEHIND)).toBe(false); });
  it('in a side-on hug, sends the near arm in front and the far arm behind', () => { const p = pose({ 11: [.03, -.5, -.17], 12: [.03, -.5, .17], 13: [.28, -.42, -.2], 15: [.5, -.4, -.14], 14: [.28, -.42, .2], 16: [.5, -.4, .16] }).parts, v = p.caps.map(c => c[5]); expect(v.filter(x => x === ARM).length).toBeGreaterThanOrEqual(2); expect(v.filter(x => x === BEHIND).length).toBe(2); expect(v).not.toContain(HAND); });
  it('does not flicker at the edge of a decision', () => { const arms = newArms(); pose(reach as any, arms); expect(arms[0].reach).toBe(true); pose({ 13: [.25, -.4, 0], 15: [.33, -.3, 0] }, arms); expect(arms[0].reach).toBe(true); expect((() => { const a = newArms(); pose({ 13: [.25, -.4, 0], 15: [.33, -.3, 0] }, a); return a[0].reach; })()).toBe(false); });
  it('notices a hand leaving the frame, and ignores nonsense from the other side', () => { expect(pose({ 13: [.9, -.48, 0], 15: [1.8, -.46, 0] }).cut).toBe(true); expect(cleanParts({ base: 'x' }).caps).toEqual([]); expect(cleanParts({ base: .4, caps: [[1, 2], [0, 0, 1, 1, .1, 1, NaN], [0, 0, 1, 1, .1, 1, 0]] }).caps.length).toBe(1); });
});
describe('framing two people', () => {
  const look = (a: Fit, b: Fit) => { const l = newLook(true); return { ...l, s0: { ...l.s0, fit: a }, s1: { ...l.s1, fit: b } }; }, F = (headW: number, top: number): Fit => ({ cx: .5, headW, top, bottom: 1, cropped: true, aspect: 16 / 9 });
  it('keeps both heads the same size and height', () => { const l = look(F(.14, .2), F(.18, .3)), va: [number, number] = [16 / 9, 16 / 9], s = closeUp(l, presetById(l.preset).slots, 4 / 3, va), r = [l.s0, l.s1].map((p, i) => placeSubject(p, s[i], 4 / 3, va[i])); expect(r[0].w * .14).toBeCloseTo(r[1].w * .18, 5); expect(r[0].y + .2 * r[0].h).toBeCloseTo(r[1].y + .3 * r[1].h, 1); for (const x of r) expect(x.y + x.h).toBeGreaterThanOrEqual(1); });
  it('rescales someone who steps back without sliding them sideways', () => { const s = presetById('together').slots[0], a = F(.2, .2), now = { ...F(.15, .3), cx: .7 }, b = resize(a, now, .75, .3), pos = (f: Fit) => { const r = placeSubject({ ...newSubject(), flip: false, fit: f }, s, 4 / 3, 16 / 9); return r.x + .7 * r.w; }; expect(pos(b)).toBeCloseTo(pos(a), 5); });
});
describe('main person', () => { it('erases a smaller figure behind, keeps the main one', () => { const m = person(320, 240, 110, 40, 60); for (let y = 60; y < 200; y++) for (let x = 270; x < 300; x++) m[y * 320 + x] = 255; const before = person(320, 240, 110, 40, 60).reduce((a, b) => a + b, 0) / 255; const after = mainPerson({ data: m, w: 320, h: 240 }).data; expect(after[100 * 320 + 285]).toBe(0); expect(after.reduce((a, b) => a + b, 0) / 255).toBeGreaterThan(before * .98); }); });
describe('trusting the sharper cut-out', () => { const m = (v: number) => ({ data: new Uint8Array(48 * 48).fill(v), w: 48, h: 48 }); it('rejects one that lost the person', () => { expect(trust(m(0), m(255))).toBe(false); expect(trust(m(255), m(255))).toBe(true); expect(trust(null, m(255))).toBe(false); }); });
describe('looks and layouts', () => {
  it('darkens people in dark scenes, warms them in warm ones, and can be turned off', () => { const d = sceneGain([.5, .5, .5], [.05, .05, .08], 1), w = sceneGain([.5, .5, .5], [.8, .5, .3], 1); expect(d[1]).toBeLessThan(1); expect(w[0]).toBeGreaterThan(w[2]); expect(sceneGain([.5, .5, .5], [.8, .5, .3], 0)).toEqual([1, 1, 1]); });
  it('packs every filter without gaps', () => { expect(new Set(FILTERS.map(f => f.id)).size).toBe(FILTERS.length); for (const f of FILTERS) { const p = packParams(f.id, 1); expect(p.length).toBe(KEYS.length); expect(p.every(Number.isFinite)).toBe(true); } });
  it('fits every photo above the caption, and the caption inside the print', () => { for (const l of LAYOUTS) { const { h, cells, caption: c } = arrange(l); expect(cells.length).toBe(l.n); for (const r of cells) { expect(r.x + r.w).toBeLessThanOrEqual(1); expect(r.y + r.h).toBeLessThan(c.y - c.name); } expect(c.y + c.name).toBeLessThan(h); } });
  it('joins two names and leaves one alone', () => { expect(joinNames(['Ana'])).toBe('Ana'); expect(joinNames(['Ana', 'Bo'])).toBe('Ana & Bo'); });
});
