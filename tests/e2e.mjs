// Drives the built app in a real browser with fake cameras. Usage: node tests/e2e.mjs <solo|together|pages> <outDir> <camA.mjpeg> <camB.mjpeg>
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
const [, , what, out, camA, camB] = process.argv, PORT = +process.env.TEST_PORT || { solo: 8801, together: 8802, pages: 8803 }[what], base = `http://localhost:${PORT}`;
const executablePath = process.env.BROWSER_PATH ?? '/usr/bin/google-chrome';
const srv = spawn('node', [process.env.BACKEND === 'supabase' ? 'tests/fake-supabase.mjs' : 'server/index.mjs'], { env: { ...process.env, PORT }, stdio: 'inherit' });
const sleep = ms => new Promise(r => setTimeout(r, ms)), problems = [];
const open = async (cam, viewport = { width: 1400, height: 860 }) => {
  const b = await puppeteer.launch({ executablePath, headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(cam ? [`--use-file-for-fake-video-capture=${cam}`] : []), ...(process.env.SOFTWARE_GL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [`--use-angle=${process.env.ANGLE ?? 'gl-egl'}`]), '--disable-features=WebRtcHideLocalIpsWithMdns', ...(process.env.EXTRA_ARGS?.split(' ') ?? [])] });
  const p = await b.newPage(); await p.setViewport(viewport);
  p.on('console', m => /context lost/.test(m.text()) && problems.push('context lost ' + cam?.split('/').pop()));
  p.on('pageerror', e => problems.push('pageerror ' + e.message)); p.on('console', m => m.type() === 'error' && !/^(INFO|W\d{4}|I\d{4})/.test(m.text()) && problems.push(((Date.now() / 1000 % 1000).toFixed(1) + ' ' + m.text()).slice(0, 900)));
  if (!open.told) { open.told = 1; console.log('GL:', await p.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); return g ? g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) : 'none'; })); }
  return { b, p };
};
const click = async (p, text, sel = 'button,a') => { const h = await p.waitForFunction((t, s) => [...document.querySelectorAll(s)].reverse().find(e => e.textContent.trim().startsWith(t) && !e.disabled && e.offsetParent !== null), { timeout: 20000 }, text, sel); await h.evaluate(e => e.click()); };
const shot = (p, n) => p.screenshot({ path: `${out}/${what}-${n}.png` });
/** Press Download and read the file that lands on disk. */
const save = async (x, n) => {
  const dir = mkdtempSync(join(tmpdir(), 'dedbooth-')); const c = await x.b.target().createCDPSession(); await c.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir }); await click(x.p, 'Download');
  let f; for (let i = 0; i < 40 && !(f = readdirSync(dir).find(y => y.endsWith('.jpg'))); i++) await sleep(150);
  if (!f) { problems.push('nothing was downloaded'); return ''; } await sleep(200); const b = readFileSync(join(dir, f)); rmSync(dir, { recursive: true }); writeFileSync(`${out}/${what}-${n}.jpg`, b); console.log('downloaded', f, b.length); return b.toString('base64');
};
const pixels = (p, b64) => p.evaluate(async b => { const i = new Image(); i.src = 'data:image/jpeg;base64,' + b; await i.decode(); const s = document.createElement('canvas'); s.width = 32; s.height = 48; const x = s.getContext('2d'); x.drawImage(i, 0, 0, 32, 48); return [...x.getImageData(0, 0, 32, 48).data]; }, b64);
const bs = [];
try {
  for (let i = 0; i < 60 && !(await fetch(base).then(r => r.ok, () => false)); i++) await sleep(250);
  if (what === 'pages') {
    const { b, p } = await open(); bs.push(b);
    for (const [n, u] of [['home', '/welcome'], ['about', '/about'], ['privacy', '/privacy'], ['gone', '/gallery']]) { await p.goto(base + u, { waitUntil: 'networkidle0' }); await sleep(3000); await p.evaluate(() => document.querySelectorAll('img[loading=lazy]').forEach(i => (i.loading = 'eager'))); await sleep(300); await p.screenshot({ path: `${out}/${what}-${n}.png`, fullPage: n === 'home' }); }
    for (const u of ['/gallery', '/booth', '/solo', '/edit/x', '/layout']) { await p.goto(base + u); await p.waitForSelector('main h1'); if (!/Nothing at this address/.test(await p.$eval('main h1', e => e.textContent))) problems.push(u + ' still exists'); }
    await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true }); await p.goto(base + '/welcome', { waitUntil: 'networkidle0' }); await sleep(3000); await shot(p, 'home-m');
    console.log('mobile overflow', await p.evaluate(() => document.documentElement.scrollWidth - innerWidth));
  }
  if (what !== 'pages') {
    const duo = what === 'together', A = await open(camA, duo ? undefined : { width: 390, height: 844, isMobile: true, hasTouch: true }), all = [A], enter = async (x, n) => { await x.p.waitForSelector('#who'); await x.p.type('#who', n); };
    bs.push(A.b); await A.p.goto(base); await enter(A, 'Ana'); await sleep(300); await shot(A.p, '1-name'); await click(A.p, 'Next'); await sleep(200); await shot(A.p, '2-ask'); await click(A.p, duo ? 'Yes' : 'No');
    if (duo) { await A.p.waitForSelector('.link'); await shot(A.p, '3-link'); const link = await A.p.$eval('.link', e => e.textContent), B = await open(camB); bs.push(B.b); all.push(B); await B.p.goto(link); await enter(B, 'Bo'); await shot(B.p, '3-guest'); await click(B.p, 'Turn on camera'); }
    await Promise.all(all.map(x => x.p.waitForSelector('.formats', { timeout: 30000 }))); await shot(A.p, '4-format'); await A.p.evaluate(d => document.querySelectorAll('.formats button')[d ? 1 : 4].click(), duo);
    await Promise.all(all.map(x => x.p.waitForSelector('.rail'))); await sleep(1500);
    const swipe = async p => { const r = await p.$eval('.stage-box', e => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; }), y = r[1] + r[3] * .3; await p.mouse.move(r[0] + r[2] * .7, y); await p.mouse.down(); await p.mouse.move(r[0] + r[2] * .3, y, { steps: 6 }); await p.mouse.up(); await sleep(400); }, plate = p => p.$eval('.nameplate', e => e.textContent);
    await swipe(A.p); await swipe(A.p); const e1 = await Promise.all(all.map(x => plate(x.p))); console.log('effect after two swipes', e1); if (e1.some(x => x !== 'Kodak')) problems.push('swipe or sync is wrong'); await sleep(1500); await shot(A.p, '5-effect'); await click(A.p, 'Use this effect'); await sleep(500);
    const last = all.at(-1); await last.p.evaluate(() => document.querySelector('.rail [aria-label="Sunday sofa"]').click()); await sleep(3500); console.log('background', await Promise.all(all.map(x => plate(x.p)))); await shot(A.p, '6-background');
    if (duo) {
      await click(last.p, 'Use this background'); await Promise.all(all.map(x => x.p.waitForSelector('.ideas'))); await click(A.p, 'Hug', '.ideas button'); await sleep(2500);
      console.log('idea', await Promise.all(all.map(x => x.p.$eval('.ideas [aria-pressed=true]', e => e.textContent)))); console.log('arms shared', await Promise.all(all.map(x => x.p.waitForFunction(() => document.documentElement.dataset.partner, { timeout: 15000 }).then(() => 'yes', () => { problems.push('no arm data from the other person'); return 'no'; }))));
      console.log('ms per frame: outline, arms, and frames per second', JSON.stringify(await Promise.all(all.map(x => x.p.evaluate(async () => { let n = 0, on = true; const f = () => { n++; if (on) requestAnimationFrame(f); }; requestAnimationFrame(f); await new Promise(r => setTimeout(r, 2000)); on = false; return [document.documentElement.dataset.segMs, document.documentElement.dataset.poseMs, n / 2]; })))));
      await shot(A.p, '6b-pose'); await click(A.p, 'Swap who'); await sleep(400); await shot(A.p, '6c-swapped');
    }
    await click(last.p, 'Start the timer');
    await A.p.waitForSelector('.tick', { timeout: 8000 }); await shot(A.p, '7-timer'); await A.p.waitForSelector('.side img', { timeout: 8000 }); await sleep(250); await shot(A.p, '8-frozen'); await A.p.waitForFunction(() => document.querySelectorAll('.side img').length === 2, { timeout: 12000 }); await sleep(2300); await shot(A.p, '9-stacked');
    await Promise.all(all.map(x => x.p.waitForSelector('.thanks img', { timeout: 45000 }))); await sleep(1200); for (const [i, x] of all.entries()) await shot(x.p, '10-thanks' + i);
const files = []; for (const [k, x] of all.entries()) files.push(await pixels(x.p, await save(x, 'final' + k)));
    if (duo) { const diff = files[0].reduce((s, v, i) => s + Math.abs(v - files[1][i]), 0) / files[0].length; console.log('difference between the two copies', diff.toFixed(2)); if (diff > 4) problems.push('host and guest got different prints'); }
    const controls = await A.p.$$eval('main a, main button', e => e.map(x => x.textContent.trim())); console.log('on the last screen:', controls.join(', '));
    await click(A.p, 'Take another'); await A.p.waitForSelector('.formats'); console.log('second round ok');
    if (duo) { const B = all[1], live = p => p.waitForFunction(() => /With /.test(document.querySelector('.chip[role=status]')?.textContent ?? ''), { timeout: 30000 }); await B.p.reload(); await B.p.waitForSelector('#who'); await click(B.p, 'Turn on camera'); await Promise.all([live(A.p), live(B.p)]); console.log('guest reloaded and came back');
      const link = A.p.url(), C = await (await B.b.createBrowserContext()).newPage(); await C.goto(link); await C.waitForSelector('#who'); await C.type('#who', 'Cy'); await click(C, 'Turn on camera'); await C.waitForFunction(() => /already has two people/.test(document.body.textContent), { timeout: 15000 }); console.log('third person turned away'); await C.close();
      await B.p.bringToFront(); await A.p.reload(); await A.p.waitForSelector('#who'); await click(A.p, 'Turn on camera'); await Promise.all([live(A.p), live(B.p)]); console.log('host reloaded and came back'); await B.b.close(); await A.p.waitForFunction(() => document.body.textContent.includes('The other person left'), { timeout: 30000 }); console.log('host saw guest leave'); }
  }
} catch (e) { problems.push('FAILED ' + e.stack); for (const [i, b] of bs.entries()) try { await (await b.pages()).at(-1).screenshot({ path: `${out}/${what}-fail${i}.png` }); } catch { /* closed */ } }
await Promise.all(bs.map(b => b.close().catch(() => { }))); srv.kill();
console.log(problems.length ? 'PROBLEMS\n' + problems.join('\n') : 'no page errors'); process.exit(problems.length ? 1 : 0);
