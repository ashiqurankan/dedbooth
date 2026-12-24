import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { Rooms } from '../server/rooms.mjs';
import { FILTERS, KEYS, packParams } from '../src/core/filters';
import { measure, newSubject, placeSubject, PRESETS, type Fit } from '../src/core/look';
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
describe('main person', () => { it('erases a smaller figure behind, keeps the main one', () => { const m = person(320, 240, 110, 40, 60); for (let y = 60; y < 200; y++) for (let x = 270; x < 300; x++) m[y * 320 + x] = 255; const before = person(320, 240, 110, 40, 60).reduce((a, b) => a + b, 0) / 255; const after = mainPerson({ data: m, w: 320, h: 240 }).data; expect(after[100 * 320 + 285]).toBe(0); expect(after.reduce((a, b) => a + b, 0) / 255).toBeGreaterThan(before * .98); }); });
describe('trusting the sharper cut-out', () => { const m = (v: number) => ({ data: new Uint8Array(48 * 48).fill(v), w: 48, h: 48 }); it('rejects one that lost the person', () => { expect(trust(m(0), m(255))).toBe(false); expect(trust(m(255), m(255))).toBe(true); expect(trust(null, m(255))).toBe(false); }); });
describe('looks and layouts', () => {
  it('darkens people in dark scenes, warms them in warm ones, and can be turned off', () => { const d = sceneGain([.5, .5, .5], [.05, .05, .08], 1), w = sceneGain([.5, .5, .5], [.8, .5, .3], 1); expect(d[1]).toBeLessThan(1); expect(w[0]).toBeGreaterThan(w[2]); expect(sceneGain([.5, .5, .5], [.8, .5, .3], 0)).toEqual([1, 1, 1]); });
  it('packs every filter without gaps', () => { expect(new Set(FILTERS.map(f => f.id)).size).toBe(FILTERS.length); for (const f of FILTERS) { const p = packParams(f.id, 1); expect(p.length).toBe(KEYS.length); expect(p.every(Number.isFinite)).toBe(true); } });
  it('fits every photo above the caption, and the caption inside the print', () => { for (const l of LAYOUTS) { const { h, cells, caption: c } = arrange(l); expect(cells.length).toBe(l.n); for (const r of cells) { expect(r.x + r.w).toBeLessThanOrEqual(1); expect(r.y + r.h).toBeLessThan(c.y - c.name); } expect(c.y + c.name).toBeLessThan(h); } });
  it('joins two names and leaves one alone', () => { expect(joinNames(['Ana'])).toBe('Ana'); expect(joinNames(['Ana', 'Bo'])).toBe('Ana & Bo'); });
});
