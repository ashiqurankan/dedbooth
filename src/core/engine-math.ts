const lum = (c: readonly number[]) => c[0] * .2126 + c[1] * .7152 + c[2] * .0722;
export function sceneGain(person: readonly number[], env: readonly number[], k: number): [number, number, number] {
  const le = Math.max(.04, lum(env)), lp = Math.max(.04, lum(person));
  const target = .22 + le * .45; // people read a little darker than a bright room, brighter than a dark one
  const e = Math.min(1.5, Math.max(.55, Math.pow(target / lp, .55 * k)));
  return env.map(v => e * Math.min(1.25, Math.max(.8, Math.pow(Math.max(.04, v) / le, .32 * k)))) as [number, number, number];
}
