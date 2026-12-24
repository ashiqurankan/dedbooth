import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { bgThumb } from '../core/backgrounds';
import { Figure } from '../ui/figures';
import { FilterThumb } from '../ui/FilterThumb';

/** The product in one gesture: two rooms slide together and become one picture. */
function Merge() {
  const [t, setT] = useState(0), touched = useRef(false);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setT(1); return; }
    let raf = 0; const t0 = performance.now() + 900;
    const f = (n: number) => { if (touched.current) return; const k = Math.min(1, Math.max(0, (n - t0) / 1900)); setT(k < .5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2); if (k < 1) raf = requestAnimationFrame(f); };
    raf = requestAnimationFrame(f); return () => cancelAnimationFrame(raf);
  }, []);
  return <div className="merge" style={{ '--t': t } as React.CSSProperties}>
    <div className="merge-pic" role="img" aria-label="Two people in different rooms move together into one photograph">
      <div className="half a"><i className="room" /><Figure i={0} /></div><div className="half b"><i className="room" /><Figure i={1} /></div></div>
    <label><span>{t > .97 ? 'Same photograph' : `${(Math.round((1 - t) * 89) * 100).toLocaleString()} km apart`}</span><input type="range" min={0} max={1} step={.005} value={t} aria-label="Bring them together" onChange={e => { touched.current = true; setT(+e.target.value); }} /></label></div>;
}
const FAQ = [
  ['Do we both need an account?', 'No. There are no accounts. One of you sends a link, the other opens it.'],
  ['Where do my photos go?', 'Nowhere. They stay in your browser until you download them, and vanish when you close the page.'],
  ['Does it work on a phone?', 'Yes, in a current version of Chrome, Safari, Edge or Firefox. For the cleanest cut-out, prop the phone up and face a window or lamp.'],
  ['Why does my outline look rough?', 'Usually the light is behind you, or your clothes match the wall. Turn towards the light and leave some space behind you.'],
  ['We cannot connect. What now?', 'Some office and mobile networks block direct video between two browsers. Try another network, such as home Wi-Fi, on one side.'],
];
export function Home() {
  return <main className="home">
    <section className="hero"><div><h1><span>Two cameras.</span> <span>Two places.</span> <span>One photograph.</span></h1><p>A free photobooth in your browser. Go in alone, or send a link and stand next to someone who is nowhere near you.</p>
      <div className="row"><Link className="btn big" href="/">Step into the booth</Link></div></div><Merge /></section>
    <section className="band"><h2>How a photo together works</h2><ol className="steps">
      <li><b>Say who's coming</b><p>Type your name. If someone is joining, you get a private link to send them.</p></li><li><b>Swipe for a look</b><p>Pick a strip or grid, an effect and a background. Both of you are lifted out of your own rooms and into the same scene, at the same size and in the same light.</p></li><li><b>Pose, then download</b><p>One countdown runs on both screens. The finished print has your names and the date typed at the bottom.</p></li></ol></section>
    <section className="band"><h2>Thirty-two ways to develop it</h2><div className="reel">{['film90', 'polaroid', 'golden', 'bw', 'pastel', 'vhs', 'moody', 'rgb'].map(f => <FilterThumb key={f} id={f} />)}</div></section>
    <section className="band"><h2>Somewhere to be</h2><div className="scenes">{['blossom', 'sofa', 'bokeh', 'd-laser', 'beach', 'snowpines', 'coffee'].map(b => <img key={b} src={b.startsWith('d-') ? bgThumb(b) : `/backgrounds/${b}.jpg`} alt="" loading="lazy" />)}</div></section>
    <section className="band faq"><h2>Questions</h2><div>{FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div></section></main>;
}
