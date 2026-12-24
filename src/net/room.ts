import type { Look } from '../core/look';
import { cleanParts, type Parts } from '../core/nearness';
import { SocketLink, type Link } from './link';
import { rpc, supabase } from './supabase';

export interface Seat { name: string; here: boolean }
export interface Shoot { id: string; by: number; at: number; count: number; gap: number; layout: string }
export type Head = { id: string; kind: 'frame' | 'mask'; key: string; shot: number; size: number; mime: string; w: number; h: number; near?: Parts | null };
export type Status = 'joining' | 'waiting' | 'connecting' | 'live' | 'lost' | 'gone' | 'full' | 'replaced';
interface Handlers {
  status(s: Status): void; roster(s: (Seat | null)[]): void; welcome(you: 0 | 1, look: Partial<Look>): void; patch(p: Partial<Look>): void;
  shoot(s: Shoot): void; stream(s: MediaStream | null): void; file(h: Head, data: Blob): void; parts(p: Parts): void;
}
const CHUNK = 16 * 1024, AV1 = 'dedbooth-av1';
const needsAv1 = () => { const ua = navigator.userAgent; if (/Linux/.test(ua) && !/Android/.test(ua)) return true; try { return localStorage.getItem(AV1) === '1'; } catch { return false; } };
const tokenKey = (id: string) => 'dedbooth-room-' + id;
export const rememberToken = (id: string, t: string) => { try { sessionStorage.setItem(tokenKey(id), t); } catch { /* reconnect will need the link again */ } };
export async function createRoom(): Promise<string> {
  const down = 'The room server is not answering. Try again in a moment.';
  if (supabase) {
    const r = await rpc('create_room').catch(e => { console.warn(e); throw new Error(down); });
    if (r.error) throw new Error('Every room is taken right now. Try again in a few minutes.');
    rememberToken(r.id, r.token); return r.id;
  }
  const r = await fetch('/api/rooms', { method: 'POST' });
  if (!r.ok) throw new Error(r.status === 429 ? 'Too many rooms created just now. Wait a minute and try again.' : down);
  const { id, token } = await r.json(); rememberToken(id, token); return id;
}

/** Signalling over a Link, video and photo files directly between the two browsers. */
export class Room {
  you: 0 | 1 = 0; seats: (Seat | null)[] = []; status: Status = 'joining';
  private av1 = needsAv1();
  private link: Link | null = null; private pc: RTCPeerConnection | null = null; private dc: RTCDataChannel | null = null; private quick: RTCDataChannel | null = null;
  private ice: RTCIceServer[] | null = null; private gen = 0; private early: RTCIceCandidateInit[] = [];
  private offset = 0; private bestRtt = Infinity; private dead = false; private retry = 0; private timers = new Set<number>(); private watch = 0;
  private out: Partial<Look> = {}; private outTimer = 0; private sending: Promise<unknown> = Promise.resolve(); private inc: { h: Head; parts: ArrayBuffer[]; got: number } | null = null;

  constructor(private id: string, private name: string, private media: MediaStream, private on: Handlers) { void this.open(); }
  /** Clock shared by both people. */
  now() { return Date.now() + this.offset; }
  private later(f: () => void, ms: number) { const t = window.setTimeout(() => { this.timers.delete(t); if (!this.dead) f(); }, ms); this.timers.add(t); return t; }
  private set(s: Status) { if (s !== this.status) { this.status = s; this.on.status(s); } }
  private send(m: object) { if (this.link?.open || (m as any).t === 'bye') this.link?.send(m); }

  private async open() {
    let token = ''; try { token = sessionStorage.getItem(tokenKey(this.id)) ?? ''; } catch { /* none */ }
    const down = () => {
      if (this.dead) return;
      if (this.status !== 'live') this.set('lost');
      this.later(() => void this.open(), Math.min(8000, 500 * 2 ** this.retry++));
    };
    const o = { room: this.id, name: this.name, token, now: () => this.now(), receive: (m: any) => { if (!this.dead) void this.receive(m); }, down };
    if (!supabase) { this.link = new SocketLink(o); return; }
    try { const { SupabaseLink } = await import('./supabase-link'); if (!this.dead) this.link = new SupabaseLink(o); } catch { down(); }
  }
  /** Learn how far this device's clock is from the shared one, trusting the quickest reply. */
  private sync() { this.bestRtt = Infinity; for (let i = 0; i < 6; i++) this.later(() => this.send({ t: 'ping', c: performance.now() }), i * 250); }
  private async receive(m: any) {
    switch (m.t) {
      case 'error': return this.stop(m.code);
      case 'replaced': return this.stop('replaced');
      case 'welcome':
        this.retry = 0; this.you = m.you; rememberToken(this.id, m.token); this.offset = m.now - Date.now(); this.sync();
        return this.on.welcome(m.you, m.look);
      case 'pong': { const rtt = performance.now() - m.c; if (rtt < this.bestRtt) { this.bestRtt = rtt; this.offset = m.s + rtt / 2 - Date.now(); } return; }
      case 'ice': this.ice = m.servers; return this.presence();
      case 'roster': { const o = 1 - this.you; if (m.seats[o]?.here && !this.seats[o]?.here) this.sync(); this.seats = m.seats; this.on.roster(m.seats); return this.presence(); }
      case 'patch': return this.on.patch(m.p);
      case 'shoot': return this.on.shoot(m);
      case 'signal': return this.signal(m.d);
    }
  }
  private presence() {
    if (!this.ice || !this.seats.length) return;
    if (!this.seats[1 - this.you]?.here) { if (this.pc && this.pc.connectionState !== 'connected') this.drop(); if (!this.pc) this.set('waiting'); return; }
    if (this.pc && this.status === 'live') return;
    if (!this.pc) { this.set('connecting'); if (this.you === 0) void this.offer(); else this.send({ t: 'signal', d: { again: true, av1: this.av1 } }); }
  }
  /** Only the host makes offers, so the two sides can never collide. */
  private async offer() {
    const g = ++this.gen; const pc = this.peer(g); this.wire(pc.createDataChannel('files')); this.wireQuick(pc.createDataChannel('parts', { ordered: false, maxRetransmits: 0 }));
    await pc.setLocalDescription(await pc.createOffer()); if (pc === this.pc) this.send({ t: 'signal', d: { g, av1: this.av1, sdp: pc.localDescription } });
  }
  private peer(g: number) {
    this.drop(); this.gen = g; const pc = this.pc = new RTCPeerConnection({ iceServers: this.ice ?? [] });
    this.media.getVideoTracks().forEach(t => { const s = pc.addTrack(t, this.media); t.contentHint = 'motion'; void this.quality(s); });
    this.codecs(pc);
    pc.onicecandidate = e => e.candidate && this.send({ t: 'signal', d: { g, ice: e.candidate } });
    pc.ontrack = e => this.on.stream(e.streams[0] ?? new MediaStream([e.track]));
    pc.ondatachannel = e => e.channel.label === 'parts' ? this.wireQuick(e.channel) : this.wire(e.channel);
    const again = () => { if (pc !== this.pc) return; this.drop(); this.set('connecting'); if (this.seats[1 - this.you]?.here) { if (this.you === 0) void this.offer(); else this.send({ t: 'signal', d: { again: true, av1: this.av1 } }); } else this.set('waiting'); };
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return; clearTimeout(this.watch);
      if (pc.connectionState === 'connected') this.set('live');
      else if (pc.connectionState === 'failed') again();
      else if (pc.connectionState === 'disconnected') { this.set('connecting'); this.watch = this.later(again, 4000); }
    };
    clearTimeout(this.watch); this.watch = this.later(() => pc.connectionState !== 'connected' && again(), 20000);
    return pc;
  }
  /**
   * On some Linux laptops the browser's hardware video decoder crashes the GPU process, and WebGL stays off until
   * the browser restarts. Pages cannot turn hardware decoding off, but AV1 avoids the crash (seen on Intel Iris Xe; VP8,
   * VP9 and H.264 all trigger it). AV1 costs more to encode, so it is used only for desktop Linux and for devices that
   * have shown the problem. The video is a preview; final photos travel separately.
   */
  private codecs(pc: RTCPeerConnection) {
    if (!this.av1) return; const all = RTCRtpReceiver.getCapabilities?.('video')?.codecs ?? [], is = (c: { mimeType: string }) => c.mimeType === 'video/AV1';
    if (all.some(is)) for (const t of pc.getTransceivers()) try { t.setCodecPreferences([...all.filter(is), ...all.filter(c => !is(c))]); } catch { /* browser default */ }
  }
  /** Call when this device lost its graphics context while video was arriving. */
  avoidDecoder() {
    if (this.av1 || !this.pc) return; this.av1 = true; try { localStorage.setItem(AV1, '1'); } catch { /* this visit only */ }
    if (this.you === 0) void this.offer(); else this.send({ t: 'signal', d: { again: true, av1: true } });
  }
  private async quality(s: RTCRtpSender) { try { const p = s.getParameters(); p.encodings = p.encodings?.length ? p.encodings : [{}]; p.encodings[0].maxBitrate = 2_500_000; await s.setParameters(p); } catch { /* browser default */ } }
  private async signal(d: any) {
    if (d.again) { const change = d.av1 && !this.av1; if (change) this.av1 = true; if (this.you === 0 && (change || !(this.pc && this.gen && this.pc.connectionState === 'new' && this.pc.signalingState === 'have-local-offer'))) void this.offer(); return; }
    try {
      if (d.sdp?.type === 'offer' && this.you === 1) {
        if (this.av1 && !d.av1) return this.send({ t: 'signal', d: { again: true, av1: true } }); // never decode a format this device cannot survive
        const pc = this.peer(d.g); this.early = []; await pc.setRemoteDescription(d.sdp); await this.flush(pc);
        await pc.setLocalDescription(await pc.createAnswer()); if (pc === this.pc) this.send({ t: 'signal', d: { g: d.g, sdp: pc.localDescription } });
      } else if (d.sdp?.type === 'answer' && d.g === this.gen && this.pc) { const pc = this.pc; await pc.setRemoteDescription(d.sdp); await this.flush(pc); }
      else if (d.ice && d.g === this.gen && this.pc) { if (this.pc.remoteDescription) await this.pc.addIceCandidate(d.ice); else this.early.push(d.ice); }
    } catch (e) { console.warn('signalling', e); }
  }
  private async flush(pc: RTCPeerConnection) { for (const c of this.early.splice(0)) await pc.addIceCandidate(c).catch(() => { }); }
  private drop() { clearTimeout(this.watch); const pc = this.pc; this.pc = null; this.dc = this.quick = null; this.inc = null; if (pc) { pc.onconnectionstatechange = null; pc.close(); this.on.stream(null); } }

  /* --- shared look --- */
  patch(p: Partial<Look>) { Object.assign(this.out, p); this.outTimer ||= window.setTimeout(() => this.flushPatch(), 40); }
  private flushPatch() { clearTimeout(this.outTimer); this.outTimer = 0; if (Object.keys(this.out).length && this.link?.open) { this.send({ t: 'patch', p: this.out }); this.out = {}; } }
  shoot(o: { count: number; gap: number; wait: number; layout: string }) { this.flushPatch(); this.send({ t: 'shoot', ...o }); }

  /** Where our arms are, many times a second. A lost message does not matter: the next one replaces it. */
  private wireQuick(c: RTCDataChannel) { this.quick = c; c.onmessage = e => { try { this.on.parts(cleanParts(JSON.parse(e.data))); } catch { /* skip */ } }; }
  parts(p: Parts) { if (this.quick?.readyState === 'open' && this.quick.bufferedAmount < 8192) this.quick.send(JSON.stringify(p)); }

  /* --- files --- */
  private wire(dc: RTCDataChannel) {
    this.dc = dc; dc.binaryType = 'arraybuffer'; dc.bufferedAmountLowThreshold = 256 * 1024;
    dc.onmessage = e => {
      if (typeof e.data === 'string') { const h = JSON.parse(e.data) as Head; this.inc = h.size > 0 && h.size <= 24e6 ? { h, parts: [], got: 0 } : null; return; }
      const f = this.inc; if (!f) return; f.parts.push(e.data); f.got += e.data.byteLength;
      if (f.got >= f.h.size) { this.inc = null; this.on.file(f.h, new Blob(f.parts, { type: f.h.mime })); }
    };
  }
  /** Files go one at a time, in order, without flooding the connection. */
  sendFile(h: Omit<Head, 'size' | 'mime'>, b: Blob): Promise<void> {
    const run = async () => {
      const dc = this.dc; if (dc?.readyState !== 'open') return;
      const buf = await b.arrayBuffer(); dc.send(JSON.stringify({ ...h, size: buf.byteLength, mime: b.type }));
      for (let i = 0; i < buf.byteLength; i += CHUNK) {
        if (dc.bufferedAmount > 1024 * 1024) await new Promise<void>(ok => { const t = setTimeout(ok, 1500); dc.addEventListener('bufferedamountlow', () => { clearTimeout(t); ok(); }, { once: true }); });
        if (dc.readyState !== 'open') return; dc.send(buf.slice(i, i + CHUNK));
      }
    };
    const p = this.sending.then(run).catch(() => { }); this.sending = p; return p;
  }
  replaceVideo(media: MediaStream) { this.media = media; const t = media.getVideoTracks()[0]; this.pc?.getSenders().forEach(s => { if (s.track?.kind === 'video' || !s.track) void s.replaceTrack(t); }); }
  private stop(s: Status) { this.drop(); this.set(s); this.dead = true; this.link?.close(); }
  leave() { this.send({ t: 'bye' }); this.dead = true; this.timers.forEach(clearTimeout); clearTimeout(this.outTimer); this.drop(); this.link?.close(); }
}
