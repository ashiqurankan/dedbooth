// Stands in for Vercel + Supabase in browser tests: serves the build under vercel.json's rules, runs supabase/setup.sql in an
// embedded Postgres, and speaks the part of the Realtime protocol the app uses. Not for production.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { WebSocketServer } from 'ws';
const { PORT = 8802, DIST = 'dist' } = process.env, conf = JSON.parse(readFileSync('vercel.json', 'utf8'));
const db = new PGlite(); await db.exec('create role anon; create role authenticated;'); await db.exec(readFileSync('supabase/setup.sql', 'utf8'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
const match = (src, path) => new RegExp('^' + src + '$').test(path);

const server = createServer(async (q, a) => {
  const path = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (path.startsWith('/rest/v1/rpc/')) {
    const fn = path.slice(13), body = JSON.parse(await new Promise(ok => { let s = ''; q.on('data', d => (s += d)).on('end', () => ok(s || '{}')); })), keys = Object.keys(body);
    if (!q.headers.apikey || !/^\w+$/.test(fn) || keys.some(k => !/^\w+$/.test(k))) { a.writeHead(401); return a.end(); }
    try {
      const r = await db.transaction(async t => { await t.exec('set local role anon'); return t.query(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as v`, keys.map(k => body[k])); });
      const v = r.rows[0].v; if (fn === 'leave_room') { a.writeHead(204); return a.end(); } a.writeHead(200, { 'Content-Type': 'application/json' }); return a.end(JSON.stringify(v));
    } catch (e) { console.log('sql', e.message); a.writeHead(400); return a.end('{}'); }
  }
  let file = normalize(join(DIST, path));
  if (!existsSync(file) || statSync(file).isDirectory()) { const w = conf.rewrites.find(r => match(r.source, path)); if (!w) { a.writeHead(404); return a.end(); } file = join(DIST, w.destination); }
  const h = { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' }; for (const r of conf.headers) if (match(r.source, path)) for (const { key, value } of r.headers) h[key] = value;
  a.writeHead(200, h); a.end(readFileSync(file));
});

const topics = new Map(); let refs = 0; // topic -> Map(socket -> { key, metas })
new WebSocketServer({ server, path: '/realtime/v1/websocket' }).on('connection', ws => {
  const out = (s, ...f) => s.readyState === 1 && s.send(JSON.stringify(f)), all = (t, ev, p) => topics.get(t)?.forEach((_, s) => out(s, null, null, t, ev, p));
  const gone = t => { const m = topics.get(t)?.get(ws); topics.get(t)?.delete(ws); if (m?.meta) all(t, 'presence_diff', { joins: {}, leaves: { [m.key]: { metas: [m.meta] } } }); };
  ws.on('close', () => { for (const t of topics.keys()) gone(t); });
  ws.on('message', (raw, binary) => {
    if (binary) { // kind 3 (client broadcast) in, kind 4 (server broadcast) out
      const [, j, r, t, e, m, enc] = raw; let at = 7 + j + r; const topic = raw.subarray(at, at += t), ev = raw.subarray(at, at += e), body = raw.subarray(at + m), name = topic.toString();
      if (raw.length > 256 * 1024 || !topics.get(name)?.has(ws)) return;
      const f = Buffer.concat([Buffer.from([4, t, e, 0, enc]), topic, ev, body]); topics.get(name).forEach((_, s) => s !== ws && s.send(f)); return;
    }
    const [join, ref, t, ev, p] = JSON.parse(raw), ok = (response = {}) => out(ws, join, ref, t, 'phx_reply', { status: 'ok', response });
    if (ev === 'phx_join') {
      if (!topics.has(t)) topics.set(t, new Map()); const room = topics.get(t); ok({ postgres_changes: [] });
      const state = {}; room.forEach(m => { if (m.meta) (state[m.key] ??= { metas: [] }).metas.push(m.meta); }); room.set(ws, { key: p.config.presence.key }); out(ws, join, null, t, 'presence_state', state);
    } else if (ev === 'presence' && p.event === 'track') { const m = topics.get(t).get(ws); m.meta = { phx_ref: 'r' + ++refs, ...p.payload }; ok(); all(t, 'presence_diff', { joins: { [m.key]: { metas: [m.meta] } }, leaves: {} }); }
    else if (ev === 'phx_leave') { ok(); gone(t); } else ok();
  });
});
server.listen(+PORT, () => console.log('server on ' + PORT));
