/** Every look is a set of numbers fed to one shader. The order here is the uniform order. */
export const KEYS = [
  'exposure', 'brightness', 'contrast', 'saturation', 'temperature', 'tint', 'fade', 'mono',
  'shR', 'shG', 'shB', 'hiR', 'hiG', 'hiB',
  'grain', 'vignette', 'leak', 'dust', 'scratches', 'bloom', 'haze', 'soft', 'flash',
  'fisheye', 'mirror', 'rgbSplit', 'vhs', 'glitch', 'pixelate', 'distort', 'motion', 'blur',
] as const;
export type Param = (typeof KEYS)[number];
export type Params = Partial<Record<Param, number>>;

export interface Filter { id: string; name: string; group: string; p: Params }
const tone = (sh: [number, number, number], hi: [number, number, number]): Params => ({ shR: sh[0], shG: sh[1], shB: sh[2], hiR: hi[0], hiG: hi[1], hiB: hi[2] });
const f = (group: string, id: string, name: string, p: Params): Filter => ({ id, name, group, p });

export const FILTERS: Filter[] = [
  f('Classic', 'none', 'No filter', {}),
  f('Vintage', 'film90', '90s Film', { contrast: .1, saturation: -.08, temperature: .18, fade: .25, grain: .4, ...tone([0, .02, .04], [.05, .03, -.03]) }),
  f('Vintage', 'kodak', 'Kodak', { contrast: .1, saturation: .1, temperature: .15, exposure: -.08, grain: .18, ...tone([.02, 0, -.02], [.03, .015, -.04]) }),
  f('Vintage', 'polaroid', 'Polaroid', { exposure: .12, contrast: -.06, saturation: -.12, fade: .4, vignette: .25, ...tone([-.01, .03, .05], [.05, .04, -.02]) }),
  f('Vintage', 'disposable', 'Disposable Camera', { contrast: .24, saturation: .12, flash: .5, grain: .42, vignette: .45, temperature: .08, leak: .25 }),
  f('Vintage', 'vfade', 'Vintage Fade', { contrast: -.12, saturation: -.3, fade: .65, temperature: .15, grain: .2 }),
  f('Vintage', 'retroflash', 'Retro Flash', { exposure: .1, contrast: .32, flash: .85, vignette: .55, saturation: -.05 }),
  f('Vintage', 'analog', 'Analog Film', { contrast: .1, fade: .2, grain: .5, dust: .5, scratches: .35, leak: .5, temperature: .1 }),
  f('Cinematic', 'warmcine', 'Warm Cinematic', { contrast: .18, vignette: .3, saturation: -.04, ...tone([-.02, .01, .04], [.1, .04, -.06]) }),
  f('Cinematic', 'coolcine', 'Cool Cinematic', { contrast: .2, vignette: .3, saturation: -.14, temperature: -.18, ...tone([-.03, .01, .06], [.01, .02, .03]) }),
  f('Cinematic', 'moody', 'Moody', { exposure: -.25, contrast: .22, saturation: -.32, vignette: .5, fade: .16, ...tone([0, .02, .03], [.02, .01, -.01]) }),
  f('Cinematic', 'golden', 'Golden Hour', { exposure: .08, temperature: .5, saturation: .1, bloom: .3, haze: .12, ...tone([.02, 0, 0], [.09, .04, -.07]) }),
  f('Cinematic', 'dramatic', 'Dramatic Lighting', { contrast: .5, vignette: .7, flash: .3, saturation: -.12 }),
  f('Cinematic', 'softcon', 'Soft Contrast', { contrast: -.2, exposure: .06, fade: .12, saturation: -.05 }),
  f('Classic', 'bw', 'Black and White', { mono: 1, contrast: .12, grain: .15 }),
  f('Classic', 'sepia', 'Sepia', { mono: 1, fade: .15, ...tone([.05, .02, -.02], [.13, .06, -.08]) }),
  f('Classic', 'monochrome', 'Monochrome', { mono: 1, contrast: -.08, fade: .15, ...tone([-.02, .01, .05], [-.01, .01, .03]) }),
  f('Classic', 'hicon', 'High Contrast', { mono: 1, contrast: .75, grain: .25 }),
  f('Classic', 'fadedfilm', 'Faded Film', { mono: .55, fade: .7, contrast: -.05, grain: .28 }),
  f('Dreamy', 'glow', 'Soft Glow', { bloom: .55, exposure: .05, contrast: -.05 }),
  f('Dreamy', 'bloom', 'Bloom', { bloom: 1, saturation: .1 }),
  f('Dreamy', 'haze', 'Haze', { haze: .5, contrast: -.08, temperature: .12 }),
  f('Dreamy', 'pastel', 'Pastel', { exposure: .15, contrast: -.22, saturation: -.12, fade: .35, bloom: .25, ...tone([.05, 0, .06], [.03, 0, .02]) }),
  f('Dreamy', 'softfocus', 'Soft Focus', { soft: .6, bloom: .15 }),
  f('Dreamy', 'dreamblur', 'Dreamy Blur', { soft: 1, bloom: .45, haze: .15 }),
  f('Creative', 'fisheye', 'Fish-eye', { fisheye: .75, vignette: .4 }),
  f('Creative', 'mirror', 'Mirror', { mirror: 1 }),
  f('Creative', 'rgb', 'RGB Split', { rgbSplit: .7 }),
  f('Creative', 'vhs', 'VHS', { vhs: .8, saturation: .12, fade: .2, rgbSplit: .2, grain: .3 }),
  f('Creative', 'glitch', 'Glitch', { glitch: .8, rgbSplit: .35 }),
  f('Creative', 'pixel', 'Pixelation', { pixelate: .5 }),
  f('Creative', 'distort', 'Color Distortion', { distort: .8 }),
  f('Creative', 'motion', 'Motion Blur', { motion: .6 }),
];
export const FILTER_GROUPS = ['Vintage', 'Cinematic', 'Classic', 'Dreamy', 'Creative'];
export const filterById = (id: string) => FILTERS.find(x => x.id === id) ?? FILTERS[0];

export const ADJUSTMENTS: { key: Param; name: string; min: number; max: number }[] = [
  { key: 'exposure', name: 'Exposure', min: -1.5, max: 1.5 }, { key: 'brightness', name: 'Brightness', min: -1, max: 1 },
  { key: 'contrast', name: 'Contrast', min: -.8, max: .8 }, { key: 'saturation', name: 'Saturation', min: -1, max: 1 },
  { key: 'temperature', name: 'Warmth', min: -1, max: 1 }, { key: 'blur', name: 'Blur', min: 0, max: 1 },
  { key: 'vignette', name: 'Vignette', min: 0, max: 1 }, { key: 'grain', name: 'Film grain', min: 0, max: 1 },
  { key: 'leak', name: 'Light leaks', min: 0, max: 1 }, { key: 'dust', name: 'Dust', min: 0, max: 1 }, { key: 'scratches', name: 'Scratches', min: 0, max: 1 },
];

/** Filter at a given strength, plus manual adjustments, as the flat uniform array. */
export function packParams(filter: string, amount: number, adjust: Params = {}): Float32Array {
  const p = filterById(filter).p;
  return Float32Array.from(KEYS, k => (p[k] ?? 0) * amount + (adjust[k] ?? 0));
}
