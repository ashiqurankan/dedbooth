import { randomBytes, timingSafeEqual } from 'node:crypto';

const token = () => randomBytes(24).toString('base64url');
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** Keys of the shared look that a participant may change. */
const KEYS = new Set(['aspect', 'bg', 'bg2', 'preset', 'front', 's0', 's1', 'filter', 'amount', 'adjust', 'match', 'shadow', 'edge', 'flow', 'layout', 'idea']);

/**
 * Rooms live in memory only. The server passes messages between two people; it never receives
 * pictures or video, and it forgets a room soon after both have left.
 */
export class Rooms {
  constructor({ idleMs = 30 * 60e3, holdMs = 45e3, maxRooms = 5000, now = Date.now } = {}) {
    Object.assign(this, { idleMs, holdMs, maxRooms, now }); this.rooms = new Map();
  }
  create() {
    this.sweep();
    if (this.rooms.size >= this.maxRooms) return null;
    const id = randomBytes(12).toString('base64url'), host = token();
    this.rooms.set(id, { id, look: {}, touched: this.now(), seats: [{ token: host, name: '', sock: null, left: 0 }, null] });
    return { id, token: host };
  }
  exists(id) { this.sweep(); return this.rooms.has(id); }
  sweep() { const t = this.now(); for (const [id, r] of this.rooms) if (!r.seats.some(s => s?.sock) && t - r.touched > this.idleMs) this.rooms.delete(id); }

  /** sock needs send(string) and close(). Returns { room, seat } or { error }. */
  join(id, name, tok, sock) {
    this.sweep();
    const room = this.rooms.get(id); if (!room) return { error: 'gone' };
    let seat = room.seats.findIndex(s => s && same(s.token, tok));
    if (seat < 0) {
      const g = room.seats[1];
      // A guest who dropped keeps the seat briefly, so nobody can slip in while they reconnect.
      if (g && (g.sock || this.now() - g.left < this.holdMs)) return { error: 'full' };
      room.seats[1] = { token: token(), name: '', sock: null, left: 0 }; seat = 1;
    }
    const s = room.seats[seat], old = s.sock;
    s.sock = sock; s.name = String(name ?? '').trim().slice(0, 24) || (seat ? 'Guest' : 'Host'); room.touched = this.now();
    if (old && old !== sock) { this.tell(old, { t: 'replaced' }); old.close(); }
    this.tell(sock, { t: 'welcome', you: seat, token: s.token, look: room.look, now: this.now() });
    this.roster(room); return { room, seat };
  }
  tell(sock, m) { try { sock.send(JSON.stringify(m)); } catch { /* closing */ } }
  all(room, m) { for (const s of room.seats) if (s?.sock) this.tell(s.sock, m); }
  roster(room) { this.all(room, { t: 'roster', seats: room.seats.map(s => s && { name: s.name, here: !!s.sock }) }); }
  leave(room, seat, sock, forGood = false) {
    const s = room.seats[seat]; if (!s || s.sock !== sock) return;
    s.sock = null; s.left = forGood ? 0 : this.now(); room.touched = this.now(); this.roster(room);
  }
  handle(room, seat, sock, m) {
    const me = room.seats[seat]; if (!me || me.sock !== sock || !m || typeof m !== 'object') return;
    const other = room.seats[1 - seat]; room.touched = this.now();
    switch (m.t) {
      case 'ping': return this.tell(sock, { t: 'pong', c: m.c, s: this.now() });
      case 'signal': if (other?.sock) this.tell(other.sock, { t: 'signal', d: m.d }); return;
      case 'patch': {
        if (!m.p || typeof m.p !== 'object') return;
        const p = Object.fromEntries(Object.entries(m.p).filter(([k]) => KEYS.has(k)));
        Object.assign(room.look, p); if (other?.sock) this.tell(other.sock, { t: 'patch', p }); return;
      }
      case 'shoot': {
        const count = Math.min(24, Math.max(1, m.count | 0)), gap = Math.min(15000, Math.max(80, +m.gap || 0)), wait = Math.min(12000, Math.max(0, +m.wait || 0));
        return this.all(room, { t: 'shoot', id: randomBytes(6).toString('hex'), by: seat, at: this.now() + wait + 600, count, gap, layout: String(m.layout ?? '').slice(0, 16) });
      }
      case 'bye': return this.leave(room, seat, sock, true);
    }
  }
}
