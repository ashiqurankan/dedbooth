import { RealtimeClient, type RealtimeChannel } from '@supabase/realtime-js';
import type { Link, LinkOptions } from './link';
import { rpc, supabase } from './supabase';

const KEYS = new Set(['aspect', 'bg', 'bg2', 'preset', 'front', 's0', 's1', 'filter', 'amount', 'adjust', 'match', 'shadow', 'edge', 'flow', 'layout', 'idea']);
const clamp = (v: unknown, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number(v) || 0));
const pick = (p: unknown) => Object.fromEntries(Object.entries(p && typeof p === 'object' ? p : {}).filter(([k]) => KEYS.has(k)));
const BEAT = 20e3, PATIENCE = 3000;
interface Here { sid: string; name: string; at: number }

/**
 * Does the Node server's job without one. The database decides who sits where, Presence says who is here, and
 * Broadcast carries messages. Whatever needs one authority (the clock, starting the countdown) is done by the host.
 */
export class SupabaseLink implements Link {
  open = false;
  private dead = false; private you: 0 | 1 = 0; private token = ''; private client: RealtimeClient | null = null; private channel: RealtimeChannel | null = null;
  private me: Here = { sid: crypto.randomUUID(), name: '', at: Date.now() }; private names = ['', '']; private other = false; private roster = '';
  private look: Record<string, unknown> = {}; private asked = false; private held: any[] = []; private patience = 0; private beat = 0;

  constructor(private o: LinkOptions) { this.me.name = o.name; void this.start().catch(e => { console.warn('room', e); this.fail(); }); }

  private async start() {
    const seat = await rpc('join_room', { room: this.o.room, tok: this.o.token }); if (this.dead) return;
    if (seat.error) return this.o.receive({ t: 'error', code: seat.error });
    this.you = seat.you; this.token = seat.token;
    this.beat = window.setInterval(() => rpc('join_room', { room: this.o.room, tok: this.token }).then(r => { if (r.error && !this.dead) this.o.receive({ t: 'error', code: r.error }); }, () => { /* next beat */ }), BEAT);
    this.client = new RealtimeClient(supabase!.url + '/realtime/v1', { params: { apikey: supabase!.key } });
    const ch = this.channel = this.client.channel(seat.topic, { config: { broadcast: { self: false }, presence: { key: String(this.you) } } });
    ch.on('presence', { event: 'sync' }, () => this.presence());
    ch.on('broadcast', { event: 'm' }, e => { if (!this.dead) this.hear(e.payload); });
    ch.subscribe(async s => {
      if (this.dead) return;
      if (s !== 'SUBSCRIBED') return this.fail();
      if (await ch.track({ ...this.me }) !== 'ok') this.fail();
    });
  }
  private cast(m: object) { void this.channel?.send({ type: 'broadcast', event: 'm', payload: m }); }

  private presence() {
    if (this.dead) return;
    const all = this.channel!.presenceState<Here>(), mine = all[this.you] ?? [], theirs = all[1 - this.you] ?? [];
    if (!mine.some(x => x.sid === this.me.sid)) return; // our own arrival has not come round yet
    if (mine.some(x => x.sid !== this.me.sid && x.at > this.me.at)) return this.o.receive({ t: 'replaced' });
    this.other = theirs.length > 0; if (this.other) this.names[1 - this.you] = String(theirs.at(-1)!.name ?? '').trim().slice(0, 24) || (this.you ? 'Host' : 'Guest');
    if (this.open) return this.tellRoster();
    if (!this.other) return this.welcome();
    if (!this.asked) { this.asked = true; this.cast({ t: 'hello' }); this.patience = window.setTimeout(() => this.welcome(), PATIENCE); }
  }
  private tellRoster() {
    const seat = (i: number) => i === this.you ? { name: this.me.name, here: true } : i === 0 || this.names[1] ? { name: this.names[i], here: this.other } : null;
    const seats = [seat(0), seat(1)], s = JSON.stringify(seats); if (s !== this.roster) { this.roster = s; this.o.receive({ t: 'roster', seats }); }
  }
  /** We know what the other person has chosen so far (or that there is nothing to know), so the room can begin. */
  private welcome() {
    if (this.open || this.dead) return; clearTimeout(this.patience); this.open = true;
    this.o.receive({ t: 'welcome', you: this.you, token: this.token, look: { ...this.look }, now: Date.now() }); this.tellRoster();
    this.o.receive({ t: 'ice', servers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    for (const m of this.held.splice(0)) this.o.receive(m);
  }

  private hear(m: any) {
    switch (m?.t) {
      case 'hello':
        if (this.open) return this.cast({ t: 'look', p: this.look });
        // Both arrived together: the host begins, and the guest asks again in case the first hello was too early to be heard.
        return this.you === 0 ? this.welcome() : this.cast({ t: 'hello' });
      case 'look': case 'patch': {
        const p = pick(m.p); Object.assign(this.look, p);
        if (this.open) this.o.receive({ t: 'patch', p }); else if (Object.keys(p).length) this.welcome(); return;
      }
      case 'signal': if (this.open) this.o.receive(m); else this.held.push(m); return;
      case 'ping': return this.cast({ t: 'pong', c: m.c, s: Date.now() });
      case 'pong': return this.o.receive(m);
      case 'want': if (this.you === 0 && this.open) this.shoot(m); return;
      case 'shoot': return this.o.receive({ ...m, count: clamp(m.count, 1, 24), gap: clamp(m.gap, 80, 15000) });
    }
  }
  send(m: any) {
    if (m.t === 'bye') { if (this.token) void rpc('leave_room', { room: this.o.room, tok: this.token }).catch(() => { }); return; }
    if (!this.open) return;
    if (m.t === 'ping' && (this.you === 0 || !this.other)) return this.o.receive({ t: 'pong', c: m.c, s: Date.now() });
    if (m.t === 'patch') Object.assign(this.look, pick(m.p));
    if (m.t === 'shoot') return this.you === 0 || !this.other ? this.shoot(m) : this.cast({ ...m, t: 'want' });
    this.cast(m);
  }
  /** One person stamps the start time, so two quick presses still give both screens the same countdown. */
  private shoot(m: any) {
    const s = { t: 'shoot', id: crypto.randomUUID(), by: this.you, at: this.o.now() + clamp(m.wait, 0, 12000) + 600, count: clamp(m.count, 1, 24), gap: clamp(m.gap, 80, 15000), layout: String(m.layout ?? '').slice(0, 16) };
    this.cast(s); this.o.receive(s);
  }
  private fail() { if (!this.dead) { this.close(); this.o.down(); } }
  close() { this.dead = true; this.open = false; clearTimeout(this.patience); clearInterval(this.beat); void this.client?.removeAllChannels().catch(() => { }); }
}
