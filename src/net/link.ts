/** What a room needs from the outside world: pass small messages to the other person. Server messages are listed in server/rooms.mjs. */
export interface Link { readonly open: boolean; send(m: any): void; close(): void }
export interface LinkOptions { room: string; name: string; token: string; now(): number; receive(m: any): void; down(): void }

/** The Node server in server/. */
export class SocketLink implements Link {
  private ws: WebSocket; private dead = false;
  constructor(o: LinkOptions) {
    const ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => this.send({ t: 'join', room: o.room, name: o.name, token: o.token });
    ws.onmessage = e => { if (!this.dead) o.receive(JSON.parse(e.data)); };
    ws.onclose = () => { if (!this.dead) { this.dead = true; o.down(); } };
  }
  get open() { return this.ws.readyState === 1; }
  send(m: any) { if (this.open) this.ws.send(JSON.stringify(m)); }
  close() { this.dead = true; this.ws.close(); }
}
