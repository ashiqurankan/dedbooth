import { useCallback, useEffect, useRef, useState } from 'react';
import { getBg } from './backgrounds';
import type { Camera } from './camera';
import { engine, outDims, type Mask } from './engine';
import { measure, newLook, resize, uid, type Look, type Subject } from './look';
import { cleanParts, flat, type Parts } from './nearness';
import { LivePose } from './pose';
import { drawPrint, layoutById } from './print';
import { blobToCanvas, renderPhoto, show, toBlob, type Still } from './render';
import { LiveSegmenter, resetStill, segmentStill, warmStill } from './segment';
import { useStore } from './store';
import { Room, type Seat, type Shoot, type Status } from '../net/room';

const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
const wait = (ms: number) => new Promise(r => setTimeout(r, Math.max(0, ms)));
const grab = (v: HTMLVideoElement) => { const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d', { willReadFrequently: true })!.drawImage(v, 0, 0); return c; };

/** What would most improve the picture right now. */
export type Tip = '' | 'turn' | 'back' | 'hand';
export interface Print { blob: Blob; url: string; strip: boolean; names: string[] }
/**
 * The booth without its buttons: live picture, room, and taking pictures.
 * Whoever uses it must keep a <video ref={mine}> and <video ref={theirs}> on the page; the canvas may come and go.
 */
export function useBooth({ camera, roomId }: { camera: Camera; roomId?: string }) {
  const two = !!roomId, stream = camera.stream!, name = useStore(s => s.name), say = useStore(s => s.say);
  const [look, setLook] = useState<Look>(() => newLook(two));
  const lookRef = useRef(look), [you, setYou] = useState<0 | 1>(0), youRef = useRef<0 | 1>(0), needFit = useRef(true);
  const [tick, setTick] = useState(0), [flash, setFlash] = useState(0), [phase, setPhase] = useState<'idle' | 'shooting' | 'working'>('idle');
  const [result, setResult] = useState<Print | null>(null);
  const [status, setStatus] = useState<Status>('joining'), [seats, setSeats] = useState<(Seat | null)[]>([]), [segError, setSegError] = useState(''), [segReady, setSegReady] = useState(false), [taken, setTaken] = useState<string[]>([]), [total, setTotal] = useState(0), [engineError, setEngineError] = useState(''), [reset, setReset] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null), mine = useRef<HTMLVideoElement>(null), theirs = useRef<HTMLVideoElement>(null), room = useRef<Room | null>(null);
  const segs = useRef<[LiveSegmenter | null, LiveSegmenter | null]>([null, null]), phaseRef = useRef(phase); phaseRef.current = phase;
  const pose = useRef<LivePose | null>(null), parts = useRef<[Parts | null, Parts | null]>([null, null]), [tip, setTip] = useState<Tip>('');
  const inbox = useRef(new Map<string, { frame?: Blob; mask?: Mask; near?: Parts; done?: () => void }>()), shootRef = useRef<(s: Shoot) => void>(() => { });

  const apply = useCallback((p: Partial<Look>) => { lookRef.current = { ...lookRef.current, ...p }; setLook(lookRef.current); }, []);
  const set = useCallback((p: Partial<Look>) => { apply(p); room.current?.patch(p); }, [apply]);
  const setMe = useCallback((p: Partial<Subject>) => { const k = youRef.current ? 's1' : 's0'; set({ [k]: { ...lookRef.current[k], ...p } }); }, [set]);
  const refit = useCallback(() => { needFit.current = true; }, []);

  useEffect(() => { void warmStill().catch(() => { }); }, []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
  useEffect(() => { const v = mine.current!; v.srcObject = stream; void v.play().catch(() => { }); room.current?.replaceVideo(stream); refit(); }, [stream, refit]);

  // Room
  useEffect(() => {
    if (!roomId) return;
    const r = new Room(roomId, name, stream, {
      status: setStatus, roster(next) { setSeats(old => { const o = 1 - r.you, a = old[o], b = next[o]; if (b?.here && !a?.here) say(`${b.name} is here`); else if (a?.here && !b?.here) say(`${a.name} left`); return next; }); },
      welcome(y, shared) {
        const first = !Object.keys(shared).length, k = y ? 's1' : 's0', own = lookRef.current[k]; youRef.current = y; setYou(y);
        apply({ ...shared, [k]: shared[k] ?? own }); r.patch(first ? lookRef.current : { [k]: lookRef.current[k] }); needFit.current = true;
      },
      patch(p) { const own = youRef.current ? 's1' : 's0'; const { [own]: _mine, ...rest } = p; if (rest.preset && rest.preset !== lookRef.current.preset) { needFit.current = true; setMe({ dx: 0, dy: 0, scale: 1 }); } apply(rest); },
      shoot: s => shootRef.current(s),
      stream(s) { const v = theirs.current; if (!v) return; v.srcObject = s; if (s) void v.play().catch(() => { }); else { segs.current[1]?.close(); segs.current[1] = null; parts.current[1] = null; } },
      parts(p) { parts.current[1] = p; document.documentElement.dataset.partner = 'yes'; },
      async file(h, blob) {
        const k = `${h.key}:${h.shot}`, e = inbox.current.get(k) ?? {}; inbox.current.set(k, e);
        if (h.kind === 'frame') { e.frame = blob; e.near = cleanParts(h.near); } else if (h.w * h.h === h.size) e.mask = { data: new Uint8Array(await blob.arrayBuffer()), w: h.w, h: h.h };
        if (e.frame && e.mask) e.done?.();
      },
    });
    room.current = r; return () => { room.current = null; r.leave(); };
    // The room lives as long as the page; camera changes go through replaceVideo.
  }, [roomId]);

  // Live picture
  useEffect(() => {
    let raf = 0, steady = 0, turn = 0, ready = false, armsAt = 0, was: { size: number; drop: number } | null = null, off = 0, tipAt = 0;
    if (two) pose.current = new LivePose(); const seed = { v: .3, at: 0 };
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop); const L = lookRef.current, y = youRef.current, vids = [mine.current, theirs.current], raw = L.bg.id === 'camera';
      if (!canvas.current || phaseRef.current === 'working') return;
      try {
        // Own outline, the partner's outline and own arms take turns, so two people cost about as much as one.
        const has = vids.map(v => !!v && v.readyState >= 2 && v.videoWidth > 0 && !!v.srcObject); turn = two ? (turn === 1 && t - armsAt <= 110 ? 0 : (turn + 1) % 3) : 0;
        [0, 1].forEach(i => { if (!has[i] || raw) return; const s = (segs.current[i] ??= new LiveSegmenter()); if (!two || turn === i) s.update(vids[i]!); if (s.error) setSegError(s.error); });
        const P = pose.current; if (P && has[0] && !raw && turn === 2 && t - armsAt > 110) { armsAt = t; const now = P.update(vids[0]!)?.parts ?? flat; if (now !== parts.current[0] || now === flat) { parts.current[0] = now; room.current?.parts(now); } }
        const m = segs.current[0]?.mask; if (m && !ready) { ready = true; setSegReady(true); }
        if (needFit.current && m && !raw) { const v = vids[0]!, f = measure(m.data, m.w, m.h, v.videoWidth / v.videoHeight); if (f) { if (++steady > 6) { steady = 0; needFit.current = false; was = null; setMe({ fit: f }); } } else steady = 0; }
        const me = lookRef.current[y ? 's1' : 's0'], r = P?.now;
        if (r && m && me.fit && !needFit.current && !raw) {
          if (!was) was = { size: r.size, drop: (r.noseY - me.fit.top) / r.size };
          else if (phaseRef.current === 'idle' && Math.abs(Math.log(r.size / was.size)) > .1) {
            off ||= t; if (t - off > 900) { off = 0; const v = vids[0]!, f = measure(m.data, m.w, m.h, v.videoWidth / v.videoHeight); if (f) { setMe({ fit: resize(me.fit, f, r.size / was.size, r.noseY - was.drop * r.size) }); was = { ...was, size: r.size }; } }
          } else off = 0;
        }
        if (two && t - tipAt > 700) { tipAt = t; const v = vids[0]!, va = v.videoWidth / v.videoHeight; setTip(!has[0] || raw ? '' : va < 1 ? 'turn' : me.fit && me.fit.headW * va > .3 ? 'back' : r?.cut ? 'hand' : ''); }
        const layer = (i: number) => has[i] ? { src: vids[i]!, w: vids[i]!.videoWidth, h: vids[i]!.videoHeight, mask: segs.current[i]?.mask ?? null, near: parts.current[i] } : null;
        const layers = two ? (y ? [layer(1), layer(0)] : [layer(0), layer(1)]) : [layer(0)];
        if (t - seed.at > 90) { seed.at = t; seed.v = Math.random(); }
        engine().render({ look: L, layers, ...outDims(L.aspect, 1080), seed: seed.v, bg: getBg }); show(canvas.current);
        if (engine().dead) { cancelAnimationFrame(raf); setReset(true); }
      } catch (e) { cancelAnimationFrame(raf); setEngineError((e as Error).message); }
    };
    raf = requestAnimationFrame(loop);
    const lost = () => { if (theirs.current?.srcObject) room.current?.avoidDecoder(); };
    const again = () => { resetStill(); segs.current.forEach(s => s?.restart()); }; let eng: ReturnType<typeof engine> | null = null; try { eng = engine(); eng.onRestore.add(again); eng.onLost.add(lost); } catch { /* the loop reports this */ }
    return () => { eng?.onRestore.delete(again); eng?.onLost.delete(lost); cancelAnimationFrame(raf); segs.current.forEach(s => s?.close()); segs.current = [null, null]; pose.current?.close(); pose.current = null; };
  }, [two, setMe]);

  // Taking pictures. Both people run this same function from the same shared start time.
  const shoot = async (s: Shoot) => {
    if (phaseRef.current !== 'idle') return; phaseRef.current = 'shooting'; setPhase('shooting'); setResult(null); setTaken([]); setTotal(s.count);
    const now = () => room.current?.now() ?? Date.now(), L = structuredClone(lookRef.current), seed = hash(s.id), layout = layoutById(s.layout);
    const y = youRef.current, own: Still[] = [], other: (Still | null)[] = [], photos: HTMLCanvasElement[] = [];
    const v = mine.current!, w = theirs.current;
    const names = two ? seats.filter(x => x?.here).map(x => x!.name) : [name];
    try {
      for (let k = 0; k < s.count; k++) {
        const T = s.at + k * s.gap;
        for (; ;) { const left = T - now(); if (left <= 0) break; if (left < 3550) setTick(left > 550 ? Math.ceil((left - 550) / 1000) || 1 : 0); await wait(Math.min(left, 100)); }
        setTick(0);
        if (!v.videoWidth) throw new Error('camera');
        const peer = w?.srcObject && w.videoWidth ? { frame: grab(w), mask: segs.current[1]?.mask ?? null, near: parts.current[1] } : null, self: Still = { frame: grab(v), mask: segs.current[0]?.mask ?? null };
        self.near = pose.current?.update(self.frame)?.parts ?? null;
        own.push(self); other.push(peer);
        if (canvas.current) { const c = document.createElement('canvas'), f = canvas.current; c.width = 640; c.height = Math.round(640 * f.height / f.width); c.getContext('2d')!.drawImage(f, 0, 0, c.width, c.height); const url = c.toDataURL('image/jpeg', .85); setTaken(t => [...t, url]); }
        setFlash(f => f + 1);
      }
      setPhase('working'); phaseRef.current = 'working';
      for (const [k, o] of own.entries()) {
        o.mask = await segmentStill(o.frame, o.mask);
        if (two && room.current?.status === 'live') {
          const f = await toBlob(o.frame, .92), m = o.mask ?? { data: new Uint8Array(1), w: 1, h: 1 };
          void room.current.sendFile({ id: uid(), kind: 'frame', key: s.id, shot: k, w: o.frame.width, h: o.frame.height, near: o.near }, f); void room.current.sendFile({ id: uid(), kind: 'mask', key: s.id, shot: k, w: m.w, h: m.h }, new Blob([m.data as Uint8Array<ArrayBuffer>]));
        }
      }
      for (const [k, o] of own.entries()) {
        let them = other[k];
        if (two && (them || room.current?.status === 'live')) {
          // Prefer the partner's original frame over the compressed video we saw.
          const key = `${s.id}:${k}`, e = inbox.current.get(key) ?? {}; inbox.current.set(key, e);
          if (!(e.frame && e.mask)) await Promise.race([new Promise<void>(r => (e.done = r)), wait(k ? 5000 : 12000)]);
          inbox.current.delete(key);
          if (e.frame && e.mask) them = { frame: await blobToCanvas(e.frame), mask: e.mask.w > 1 ? e.mask : them?.mask ?? null, near: e.near };
          else if (them) them.mask = await segmentStill(them.frame, them.mask);
        }
        photos.push(await renderPhoto(L, two ? (y ? [them, o] : [o, them]) : [o], (seed + k * .137) % 1, 1200));
      }
      const blob = await toBlob(await drawPrint(layout, photos, names, new Date(s.at)), .95);
      setResult({ blob, url: URL.createObjectURL(blob), strip: layout.strip, names });
    } catch (e) { console.error(e); say((e as Error).message === 'camera' ? 'The camera stopped, so nothing was taken.' : 'That photo did not work out. Try again.'); }
    setPhase('idle'); phaseRef.current = 'idle'; setTick(0);
  };
  shootRef.current = s => void shoot(s);

  return { say, look, set, me: look[you ? 's1' : 's0'], you, tick, flash, phase, taken, total, tip, refit, result, setResult, status, seats, segError, segReady, engineError, reset, canvas, mine, theirs, room, shoot };
}
