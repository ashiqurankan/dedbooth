import photos from '../photo-backgrounds.json';
import type { BgSource } from './engine';

export interface BgInfo { id: string; name: string; cat: string; credit?: string; source?: string }
type C = CanvasRenderingContext2D;
const W = 1600, H = 1200;
const rnd = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const lin = (c: C, y0: number, y1: number, ...s: [number, string][]) => { const g = c.createLinearGradient(0, y0, 0, y1); s.forEach(([o, k]) => g.addColorStop(o, k)); return g; };
const glow = (c: C, x: number, y: number, r: number, col: string, a = 1) => {
  const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, col); g.addColorStop(1, col.length === 7 ? col + '00' : 'transparent');
  c.globalAlpha = a; c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); c.globalAlpha = 1;
};
const speckle = (c: C, a: number, seed = 5) => { const r = rnd(seed); for (let i = 0; i < 26000; i++) { c.fillStyle = r() > .5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`; c.fillRect(r() * W, r() * H, 2, 2); } };
/** A paper roll: lit wall, soft sweep, floor. */
const paper = (wall: string, floor: string, light = .55, shade = .3) => (c: C) => {
  c.fillStyle = lin(c, 0, H, [0, wall], [.72, wall], [.86, floor], [1, floor]); c.fillRect(0, 0, W, H);
  glow(c, W * .42, H * .34, 900, '#ffffff', light);
  const v = c.createRadialGradient(W * .45, H * .4, 500, W / 2, H / 2, 1250); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(0,0,0,${shade})`);
  c.fillStyle = v; c.fillRect(0, 0, W, H); speckle(c, .018);
};
const pleats = (dark: string, mid: string, hi: string) => (c: C) => {
  const r = rnd(11); let x = -20;
  c.fillStyle = mid; c.fillRect(0, 0, W, H);
  while (x < W) {
    const w = 46 + r() * 60, g = c.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, dark); g.addColorStop(.35, mid); g.addColorStop(.55, hi); g.addColorStop(.75, mid); g.addColorStop(1, dark);
    c.fillStyle = g; c.beginPath(); c.moveTo(x, 0); c.lineTo(x + w + 1, 0); c.quadraticCurveTo(x + w + 9 * (r() - .5), H * .6, x + w + 1, H); c.lineTo(x, H); c.fill(); x += w;
  }
  c.fillStyle = lin(c, 0, H, [0, 'rgba(0,0,0,.4)'], [.25, 'rgba(0,0,0,0)'], [.8, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.35)']); c.fillRect(0, 0, W, H); speckle(c, .02);
};
/** Inside a photobooth: curtain behind, panelled sides, a light box above, a bench along the bottom. */
const booth = (dark: string, mid: string, hi: string, wall: [string, string]) => (c: C) => {
  pleats(dark, mid, hi)(c); glow(c, W / 2, H * .38, 820, '#fff1dc', .3);
  for (const side of [0, 1]) {
    c.save(); if (side) { c.translate(W, 0); c.scale(-1, 1); }
    const g = c.createLinearGradient(0, 0, 190, 0); g.addColorStop(0, wall[0]); g.addColorStop(.86, wall[1]); g.addColorStop(1, wall[0]); c.fillStyle = g;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(150, 0); c.lineTo(190, 130); c.lineTo(190, H); c.lineTo(0, H); c.fill();
    c.strokeStyle = 'rgba(0,0,0,.28)'; c.lineWidth = 5; c.strokeRect(-20, H * .2, 150, H * .56);
    const s = c.createLinearGradient(190, 0, 330, 0); s.addColorStop(0, 'rgba(0,0,0,.5)'); s.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = s; c.fillRect(190, 0, 140, H); c.restore();
  }
  c.fillStyle = lin(c, 0, 130, [0, wall[0]], [1, wall[1]]); c.beginPath(); c.moveTo(150, 0); c.lineTo(W - 150, 0); c.lineTo(W - 190, 100); c.lineTo(190, 100); c.fill();
  c.fillStyle = '#fff6e6'; c.fillRect(260, 34, W - 520, 40); glow(c, W / 2, 54, 720, '#ffe9c4', .5);
  c.fillStyle = lin(c, H * .9, H, [0, 'rgba(0,0,0,.55)'], [.12, wall[0]], [1, wall[1]]); c.fillRect(150, H * .92, W - 300, H * .08); speckle(c, .02);
};
const heart = (c: C, x: number, y: number, s: number, rot = 0) => {
  c.save(); c.translate(x, y); c.rotate(rot); c.scale(s, s); c.beginPath(); c.moveTo(0, .9); c.bezierCurveTo(-1.5, -.1, -.9, -1.1, 0, -.4); c.bezierCurveTo(.9, -1.1, 1.5, -.1, 0, .9); c.fill(); c.restore();
};
const bokeh = (base: [string, string], cols: string[], n: number, seed: number) => (c: C) => {
  c.fillStyle = lin(c, 0, H, [0, base[0]], [1, base[1]]); c.fillRect(0, 0, W, H); const r = rnd(seed);
  for (let i = 0; i < n; i++) {
    const x = r() * W, y = r() * H * .85, s = 14 + r() * r() * 80; c.globalAlpha = .18 + r() * .5; c.fillStyle = cols[Math.floor(r() * cols.length)];
    c.beginPath(); c.arc(x, y, s, 0, 7); c.fill(); c.globalAlpha *= .8; c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.stroke();
  }
  c.globalAlpha = 1;
};

const DRAWN: Record<string, [string, string, (c: C) => void]> = {
  'd-booth': ['Photobooth', 'booth', booth('#4d0710', '#9c1826', '#cf4048', ['#3a241a', '#6a4430'])],
  'd-boothgreen': ['Green photobooth', 'booth', booth('#07251f', '#13523f', '#2f806a', ['#b9a88c', '#e2d5bd'])],
  'd-boothblue': ['Blue photobooth', 'booth', booth('#0d1c40', '#1f3f7d', '#4a72bb', ['#7e8288', '#c3c7cb'])],
  'd-white': ['White paper', 'studio', paper('#eeeeec', '#dcdcd9', .6, .14)],
  'd-beige': ['Beige paper', 'studio', paper('#d9c7ae', '#c5b092', .4, .28)],
  'd-black': ['Black paper', 'studio', paper('#26282a', '#17181a', .16, .55)],
  'd-pink': ['Pink paper', 'studio', paper('#f2b3c6', '#e79bb3', .4, .2)],
  'd-mint': ['Mint paper', 'studio', paper('#a9d8c4', '#8fc7b0', .4, .2)],
  'd-lilac': ['Lilac paper', 'studio', paper('#c4b8e6', '#aea0d8', .4, .2)],
  'd-dawn': ['Dawn gradient', 'studio', c => { c.fillStyle = lin(c, 0, H, [0, '#6d84d6'], [.45, '#e6a0c4'], [.8, '#ffc79a'], [1, '#ffdcb0']); c.fillRect(0, 0, W, H); speckle(c, .02); }],
  'd-curtain': ['Booth curtain', 'vintage', pleats('#07251f', '#10493c', '#2b7a66')],
  'd-redcurtain': ['Red curtain', 'vintage', pleats('#4d0710', '#a11624', '#d9434a')],
  'd-canvas': ['Painted canvas', 'vintage', c => {
    c.fillStyle = '#5b5a4c'; c.fillRect(0, 0, W, H); const r = rnd(8);
    for (let i = 0; i < 520; i++) glow(c, r() * W, r() * H, 80 + r() * 240, ['#7d7862', '#48483f', '#8d856d', '#3c4240', '#6d6a5a'][Math.floor(r() * 5)], .16);
    glow(c, W / 2, H * .42, 760, '#b9ae90', .5); speckle(c, .03);
  }],
  'd-laser': ['90s laser portrait', 'vintage', c => {
    c.fillStyle = lin(c, 0, H, [0, '#141142'], [.6, '#2c1b6b'], [1, '#0d0c2c']); c.fillRect(0, 0, W, H);
    glow(c, W * .3, H * .4, 700, '#5b3bd1', .6); glow(c, W * .8, H * .7, 600, '#c0338f', .4); const r = rnd(21);
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 26; i++) {
      const y = r() * H * 1.7 - H * .4, col = ['#ff3fa4', '#37d5ff', '#8a6bff'][i % 3], sl = (i % 2 ? 1 : -1) * (300 + r() * 260);
      for (const [lw, a] of [[16, .1], [6, .25], [2, .9]]) { c.strokeStyle = col; c.globalAlpha = a; c.lineWidth = lw; c.beginPath(); c.moveTo(0, y); c.lineTo(W, y + sl); c.stroke(); }
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  }],
  'd-diner': ['Retro diner', 'urban', c => {
    c.fillStyle = '#bfe3dc'; c.fillRect(0, 0, W, H); glow(c, W * .5, 200, 900, '#ffffff', .6);
    c.fillStyle = '#c62f3f'; c.fillRect(0, H * .56, W, H * .3);
    for (let x = 0; x < W; x += 80) { const g = c.createLinearGradient(x, 0, x + 80, 0); g.addColorStop(0, 'rgba(60,0,10,.55)'); g.addColorStop(.5, 'rgba(255,190,190,.28)'); g.addColorStop(1, 'rgba(60,0,10,.55)'); c.fillStyle = g; c.fillRect(x, H * .56, 80, H * .3); }
    c.fillStyle = lin(c, H * .53, H * .57, [0, '#fff'], [.5, '#9aa5a8'], [1, '#eef']); c.fillRect(0, H * .53, W, H * .035);
    for (let y = 0; y < 5; y++) for (let x = 0; x < 28; x++) { c.fillStyle = (x + y) % 2 ? '#f4f1e8' : '#23282b'; c.fillRect(x * 58, H * .86 + y * 34, 58, 34); }
    for (const [col, y] of [['#ff5d8f', 150], ['#3fc7d6', 185]] as const) for (const [lw, a] of [[30, .15], [8, 1]]) { c.strokeStyle = col; c.globalAlpha = a; c.lineWidth = lw; c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); } c.globalAlpha = 1;
  }],
  'd-hearts': ['Valentine wall', 'occasion', c => { c.fillStyle = lin(c, 0, H, [0, '#d8345f'], [1, '#a31943']); c.fillRect(0, 0, W, H); const r = rnd(4); for (let i = 0; i < 90; i++) { c.fillStyle = ['#ff8fae', '#ffd0dc', '#f0557f', '#7c0f31'][i % 4]; c.globalAlpha = .85; heart(c, r() * W, r() * H, 18 + r() * 48, (r() - .5) * .8); } c.globalAlpha = 1; glow(c, W / 2, H * .4, 800, '#ffe3ea', .35); }],
  'd-confetti': ['Confetti drop', 'occasion', c => { paper('#f6d34f', '#e9bf35', .4, .12)(c); const r = rnd(17); for (let i = 0; i < 420; i++) { c.save(); c.translate(r() * W, r() * H); c.rotate(r() * 6); c.fillStyle = ['#e4447c', '#2a8f7a', '#3e62d8', '#ffffff', '#ef7d2e'][i % 5]; c.fillRect(0, 0, 10 + r() * 16, 7 + r() * 9); c.restore(); } }],
  'd-graduation': ['Graduation night', 'occasion', bokeh(['#0c1c3e', '#1d3569'], ['#f3cf6b', '#e8b63c', '#fff0be', '#4a6ab5'], 130, 31)],
  'd-christmas': ['Christmas lights', 'occasion', bokeh(['#07261a', '#123d2a'], ['#ff5a4a', '#ffcf5c', '#54d07d', '#ffe9b8', '#ff8a3c'], 170, 47)],
  'd-y2k': ['Y2K chrome', 'fantasy', c => {
    c.fillStyle = lin(c, 0, H, [0, '#9fc9ff'], [.5, '#e3d2ff'], [1, '#ffc6ea']); c.fillRect(0, 0, W, H); const r = rnd(9);
    for (let i = 0; i < 46; i++) { const x = r() * W, y = r() * H, s = 20 + r() * r() * 170, g = c.createRadialGradient(x - s * .35, y - s * .4, s * .05, x, y, s); g.addColorStop(0, '#ffffff'); g.addColorStop(.35, 'rgba(210,225,255,.75)'); g.addColorStop(.7, 'rgba(140,150,220,.55)'); g.addColorStop(.88, 'rgba(255,255,255,.85)'); g.addColorStop(1, 'rgba(120,120,200,.5)'); c.fillStyle = g; c.beginPath(); c.arc(x, y, s, 0, 7); c.fill(); }
  }],
};

export const BACKGROUNDS: BgInfo[] = [
  ...Object.entries(DRAWN).map(([id, [name, cat]]) => ({ id, name, cat })),
  ...photos.map(p => ({ id: p.id, name: p.name, cat: p.cat, credit: p.creator, source: p.source })),
];

const cache = new Map<string, BgSource>(), pending = new Map<string, Promise<BgSource | undefined>>();
const mean = (img: CanvasImageSource): [number, number, number] => {
  const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d')!; x.drawImage(img, 0, 0, 16, 16);
  const d = x.getImageData(0, 0, 16, 16).data, s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += d[i + k];
  return s.map(v => v / 256 / 255) as [number, number, number];
};
export const loadImage = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That image could not be read.')); i.src = src; });

export function loadBg(id: string): Promise<BgSource | undefined> {
  if (id === 'camera') return Promise.resolve(undefined);
  const hit = cache.get(id); if (hit) return Promise.resolve(hit);
  let p = pending.get(id);
  if (!p) {
    p = (async () => {
      let img: HTMLImageElement | HTMLCanvasElement;
      if (DRAWN[id]) { img = document.createElement('canvas'); img.width = W; img.height = H; DRAWN[id][2](img.getContext('2d')!); }
      else if (photos.some(x => x.id === id)) img = await loadImage(`/backgrounds/${id}.jpg`);
      else return undefined;
      const s = { img, w: img.width, h: img.height, mean: mean(img) }; cache.set(id, s); return s;
    })().catch(() => undefined).finally(() => pending.delete(id));
    pending.set(id, p);
  }
  return p;
}
/** For the render loop: returns what is ready and starts loading what is not. */
export const getBg = (id: string) => { const s = cache.get(id); if (!s) void loadBg(id); return s; };

const thumbs = new Map<string, string>();
export function bgThumb(id: string): string {
  if (!DRAWN[id]) return `/backgrounds/thumb/${id}.jpg`;
  let t = thumbs.get(id);
  if (!t) {
    const c = document.createElement('canvas'); c.width = 240; c.height = 180; const x = c.getContext('2d')!; x.scale(240 / W, 180 / H); DRAWN[id][2](x);
    t = c.toDataURL('image/jpeg', .8); thumbs.set(id, t);
  }
  return t;
}
