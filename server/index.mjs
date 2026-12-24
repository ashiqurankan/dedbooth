import { createHmac } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Rooms } from './rooms.mjs';

const { PORT = 8787, HOST = '0.0.0.0', TURN_URL, TURN_SECRET, ALLOWED_ORIGIN, TRUST_PROXY } = process.env;
const STUN_URL = process.env.STUN_URL ?? 'stun:stun.l.google.com:19302';
const dist = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const rooms = new Rooms();
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.tflite': 'application/octet-stream' };
const SECURITY = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; connect-src 'self' ws: wss: blob: data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};

const hits = new Map();
setInterval(() => { hits.clear(); rooms.sweep(); }, 60e3).unref();
const ipOf = req => (TRUST_PROXY && String(req.headers['x-forwarded-for'] ?? '').split(',').pop().trim()) || req.socket.remoteAddress;
const limited = (req, what, max) => { const k = what + ipOf(req), n = (hits.get(k) ?? 0) + 1; hits.set(k, n); return n > max; };
const okOrigin = req => { const o = req.headers.origin; if (!o) return false; if (ALLOWED_ORIGIN) return o === ALLOWED_ORIGIN; try { return new URL(o).hostname === new URL('http://' + req.headers.host).hostname; } catch { return false; } };

function ice() {
  const servers = STUN_URL ? [{ urls: STUN_URL }] : [];
  if (TURN_URL && TURN_SECRET) { // coturn "use-auth-secret": credentials that expire by themselves
    const username = String(Math.floor(Date.now() / 1000) + 6 * 3600);
    servers.push({ urls: TURN_URL.split(','), username, credential: createHmac('sha1', TURN_SECRET).update(username).digest('base64') });
  }
  return servers;
}

const server = createServer((req, res) => {
  const json = (code, b) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...SECURITY }); res.end(JSON.stringify(b)); };
  let path; try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return json(400, { error: 'bad request' }); }
  if (path === '/api/rooms' && req.method === 'POST') {
    if (!okOrigin(req)) return json(403, { error: 'origin' });
    if (limited(req, 'create', 20)) return json(429, { error: 'busy' });
    const r = rooms.create(); return r ? json(201, r) : json(503, { error: 'busy' });
  }
  if (path.startsWith('/api/')) return json(404, { error: 'not found' });
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(405, { error: 'method' });
  let file = normalize(join(dist, path));
  if (file !== dist && !file.startsWith(dist + sep)) return json(403, { error: 'forbidden' });
  if (!existsSync(file) || statSync(file).isDirectory()) { if (extname(path)) return json(404, { error: 'not found' }); file = join(dist, 'index.html'); }
  if (!existsSync(file)) return json(503, { error: 'Run "npm run build" first.' });
  const cache = path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : /^\/(models|wasm|backgrounds)\//.test(path) ? 'public, max-age=86400' : 'no-cache';
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Content-Length': statSync(file).size, 'Cache-Control': cache, ...SECURITY });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
server.on('upgrade', (req, socket, head) => {
  if (!req.url.startsWith('/ws') || !okOrigin(req) || limited(req, 'ws', 60)) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
  wss.handleUpgrade(req, socket, head, ws => {
    let at = null, count = 0, alive = true;
    const second = setInterval(() => { count = 0; }, 1000), beat = setInterval(() => { if (!alive) return ws.terminate(); alive = false; ws.ping(); }, 15000);
    const noJoin = setTimeout(() => at || ws.close(), 10000);
    ws.on('pong', () => { alive = true; });
    ws.on('error', () => { });
    ws.on('message', data => {
      if (++count > 150) return ws.close(1008);
      let m; try { m = JSON.parse(data); } catch { return; }
      if (at) return rooms.handle(at.room, at.seat, ws, m);
      if (m?.t !== 'join') return;
      const r = rooms.join(String(m.room), m.name, m.token, ws);
      if (r.error) { rooms.tell(ws, { t: 'error', code: r.error }); return ws.close(); }
      at = r; rooms.tell(ws, { t: 'ice', servers: ice() });
    });
    ws.on('close', () => { clearInterval(second); clearInterval(beat); clearTimeout(noJoin); if (at) rooms.leave(at.room, at.seat, ws); });
  });
});
server.listen(+PORT, HOST, () => console.log(`DEDBOOTH server on http://localhost:${PORT}`));
