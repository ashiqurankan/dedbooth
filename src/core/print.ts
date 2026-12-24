import type { Rect } from './look';

export interface Layout { id: string; n: number; cols: number; strip: boolean }
const L = (id: string, n: number, cols: number): Layout => ({ id, n, cols, strip: cols === 1 });
export const LAYOUTS: Layout[] = [L('strip2', 2, 1), L('strip3', 3, 1), L('strip4', 4, 1), L('strip6', 6, 1), L('grid2', 4, 2), L('grid3', 9, 3)];
export const layoutById = (id?: string) => LAYOUTS.find(l => l.id === id) ?? LAYOUTS[2];
const BORDER = .05, GAP = .03, PHOTO = 4 / 3;

/** Where everything goes, in units of the print's width. The caption sits below the last row. */
export function arrange(l: Layout): { h: number; cells: Rect[]; caption: { y: number; name: number; date: number } } {
  const w = (1 - 2 * BORDER - GAP * (l.cols - 1)) / l.cols, h = w / PHOTO, rows = l.n / l.cols, foot = l.strip ? .24 : .17, bottom = BORDER + rows * h + (rows - 1) * GAP;
  const name = l.strip ? .085 : .058, height = bottom + foot + BORDER;
  return { h: height, cells: Array.from({ length: l.n }, (_, i) => ({ x: BORDER + (i % l.cols) * (w + GAP), y: BORDER + Math.floor(i / l.cols) * (h + GAP), w, h })), caption: { y: (bottom + height) / 2, name, date: name * .68 } };
}
export const joinNames = (n: string[]) => n.filter(Boolean).join(' & ');
export const longDate = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

/** The finished strip or grid, with the names and date typed along the bottom. */
export async function drawPrint(l: Layout, photos: HTMLCanvasElement[], names: string[], date: Date): Promise<HTMLCanvasElement> {
  await document.fonts.load('40px "Special Elite"').catch(() => { });
  const W = l.strip ? 1200 : 2000, a = arrange(l), c = document.createElement('canvas'); c.width = W; c.height = Math.round(W * a.h);
  const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  a.cells.forEach((r, i) => photos[i] && x.drawImage(photos[i], r.x * W, r.y * W, r.w * W, r.h * W));
  x.fillStyle = '#17221f'; x.textAlign = 'center'; x.textBaseline = 'middle';
  const type = (t: string, size: number, y: number) => { x.font = `${size * W}px "Special Elite"`; const w = x.measureText(t).width, max = W * .9; if (w > max) x.font = `${size * W * max / w}px "Special Elite"`; x.fillText(t, W / 2, y * W); };
  type(joinNames(names), a.caption.name, a.caption.y - a.caption.name * .55); type(longDate(date), a.caption.date, a.caption.y + a.caption.name * .65);
  return c;
}
