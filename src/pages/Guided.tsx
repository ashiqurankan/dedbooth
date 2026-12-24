import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { BACKGROUNDS, bgThumb } from '../core/backgrounds';
import { useCamera, type Camera } from '../core/camera';
import { outDims } from '../core/engine';
import { FILTERS } from '../core/filters';
import { newBg, uid } from '../core/look';
import { arrange, joinNames, layoutById, LAYOUTS, longDate } from '../core/print';
import { useStore } from '../core/store';
import { useBooth } from '../core/useBooth';
import { createRoom, type Status } from '../net/room';
import { copy, Icon } from '../ui/bits';
import { Figure } from '../ui/figures';
import { FilterThumb } from '../ui/FilterThumb';
import { Live } from '../ui/Live';

/** Things to try together. The words are the same on both screens. */
const IDEAS: { id: string; name: string; how: string }[] = [
  { id: 'free', name: 'Anything', how: 'You are in the same picture. Move towards each other until you touch.' },
  { id: 'arm', name: 'Arm around', how: 'One of you reaches an arm out sideways. The other steps in until it is round their shoulders.' },
  { id: 'hug', name: 'Hug', how: 'Turn to face each other, step in and wrap your arms round.' },
  { id: 'kiss', name: 'Kiss', how: 'Turn side-on and lean in slowly until you meet on screen.' },
  { id: 'heads', name: 'Heads together', how: 'Lean your heads towards each other until they touch.' },
  { id: 'shake', name: 'Handshake', how: 'Reach across with one hand and line your palms up on screen.' },
  { id: 'five', name: 'High five', how: 'Raise the hand nearest the other person until your palms meet.' },
  { id: 'back', name: 'Back to back', how: 'Turn your backs to each other, then look at the camera.' },
];
const TIPS = { turn: 'Turn your phone sideways so your arms fit in', back: 'Move back a little so your arms fit in', hand: 'Your hand is leaving your camera\'s view' };
const ENDED: Partial<Record<Status, string>> = { gone: 'This room has closed', full: 'This room already has two people', replaced: 'You opened this room in another tab' };

/** The print you are about to make. The caption fills in as you type. */
function Sample({ names }: { names: string }) {
  const two = names.includes('&');
  return <div className="sample" aria-hidden="true">{[0, 1, 2].map(i => <div key={i} className={two ? 'two' : ''} data-i={i}><Figure i={0} />{two && <Figure i={1} />}</div>)}<p style={{ fontSize: `min(1.45rem, ${14 / Math.max(8, names.length) * 1.55}rem)` }}>{names || '\u00a0'}</p><p>{longDate(new Date())}</p></div>;
}

/** Front door: name, company, then the booth. `id` is set when someone arrives through an invitation link. */
export function Guided({ id }: { id?: string }) {
  const cam = useCamera(), { name: saved, setName: remember } = useStore(), [, go] = useLocation(), [name, setName] = useState(saved), [step, setStep] = useState<'name' | 'ask'>('name'), [mode, setMode] = useState<'' | 'solo' | 'room'>(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const start = async (m: 'solo' | 'room') => { if (await cam.start({ height: 1080 })) setMode(m); };
  const invite = async () => { setBusy(true); setErr(''); try { go('/j/' + await createRoom()); await start('room'); } catch (e) { setErr(e instanceof TypeError ? 'The room server is not answering. Check your connection and try again.' : (e as Error).message); } setBusy(false); };
  const alone = () => { setMode('solo'); go('/'); };
  if (cam.stream && mode) return <Session key={mode} camera={cam} roomId={mode === 'room' ? id : undefined} onAlone={alone} onLeave={() => { cam.stop(); setMode(''); setStep('ask'); go('/'); }} />;
  const clean = name.trim(), waiting = busy || cam.busy;
  return <main className="guide door-step"><header><Link href="/" className="wordmark">DEDBOOTH</Link><nav><Link href="/welcome">How it works</Link></nav></header>
    <div className="ask-wrap"><div>
      {step === 'name' ? <form key="name" onSubmit={e => { e.preventDefault(); if (!clean) return; remember(clean); if (id) void start('room'); else setStep('ask'); }}>
        <h1><label htmlFor="who">What's your name?</label></h1>
        <input id="who" className="type" autoFocus required maxLength={24} value={name} onChange={e => setName(e.target.value)} autoComplete="given-name" />
        <p>{id ? <><b>You're joining someone's booth, and they will see your camera.</b> There is no sound. They can also download the photos you take together.</> : 'It gets typed at the bottom of your photos.'}</p>
        {cam.error && <p className="error" role="alert">{cam.error}</p>}
        <button className="btn big" disabled={!clean || waiting}>{waiting ? 'Waiting for permission…' : id ? 'Turn on camera and join' : 'Next'}</button></form>
        : <div key="ask"><h1>Anyone else in the booth with you, {clean}?</h1><p>If they are somewhere else, you get a link to send them. They will see your camera, and you will see theirs.</p>
          {(err || cam.error) && <p className="error" role="alert">{err || cam.error}</p>}
          <div className="row"><button className="btn big" disabled={waiting} onClick={() => id ? void start('room') : void invite()}>Yes, invite someone</button><button className="btn big line" disabled={waiting} onClick={() => { go('/'); void start('solo'); }}>No, just me</button></div>
          <p className="small">{waiting ? 'Allow the camera when your browser asks.' : 'Your browser will ask to use the camera next.'}</p><button className="textbtn" onClick={() => setStep('name')}>Change name</button></div>}
    </div><Sample names={step === 'ask' ? `${clean} & …` : clean} /></div>
    <footer><Link href="/about">About</Link><Link href="/privacy">Privacy</Link></footer></main>;
}

interface Item { id: string; name: string }
/** One big live picture; swipe it, use the arrows, or tap a thumbnail. */
function Swiper({ title, items, value, onPick, thumb, stage, action, onDone, onBack }: { title: string; items: Item[]; value: string; onPick(id: string): void; thumb(i: Item): ReactNode; stage(swipe: (d: 1 | -1) => void, over: ReactNode): ReactNode; action: string; onDone(): void; onBack(): void }) {
  const i = Math.max(0, items.findIndex(x => x.id === value)), rail = useRef<HTMLDivElement>(null), live = useRef({ i, onPick }); live.current = { i, onPick };
  const step = (d: number) => { const n = (live.current.i + d + items.length) % items.length; live.current.onPick(items[n].id); };
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1); else return; e.preventDefault(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); });
  useEffect(() => { const r = rail.current, b = r?.children[i] as HTMLElement | undefined; if (r && b) r.scrollTo({ left: b.offsetLeft - (r.clientWidth - b.offsetWidth) / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, [i]);
  return <><h1>{title}</h1>
    {stage(step, <><button className="arrow l" aria-label="Previous" onClick={() => step(-1)}><Icon n="prev" /></button><button className="arrow r" aria-label="Next" onClick={() => step(1)}><Icon n="next" /></button><div className="nameplate" aria-live="polite">{items[i].name}</div></>)}
    <div className="rail" ref={rail}>{items.map(x => <button key={x.id} aria-pressed={x.id === items[i].id} aria-label={x.name} onClick={() => onPick(x.id)}>{thumb(x)}</button>)}</div>
    <div className="row next"><button className="btn quiet" onClick={onBack}>Back</button><button className="btn pink big" onClick={onDone}>{action}</button></div></>;
}

/** A finished shot: appears over the live picture, holds for a moment, then shrinks into its place at the side. */
function Shot({ src, from, n }: { src: string; from: React.RefObject<HTMLCanvasElement>; n: number }) {
  const ref = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!, big = from.current?.getBoundingClientRect(); if (!big || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = el.getBoundingClientRect(), t = `translate(${big.left - to.left}px,${big.top - to.top}px) scale(${big.width / to.width},${big.height / to.height})`;
    const a = el.animate([{ transform: t, offset: 0 }, { transform: t, offset: .5, easing: 'cubic-bezier(.6,0,.2,1)' }, { transform: 'none', offset: 1 }], { duration: 1500 }); return () => a.cancel();
  }, [from]);
  return <img ref={ref} src={src} alt={`Photo ${n}`} />;
}

function Session({ camera, roomId, onAlone, onLeave }: { camera: Camera; roomId?: string; onAlone(): void; onLeave(): void }) {
  const b = useBooth({ camera, roomId }), { look, set, phase, status, seats, you, result } = b, [met, setMet] = useState(!roomId);
  const partner = seats[1 - you], here = !!partner?.here, layout = layoutById(look.layout), flow = look.flow ?? 'format', d = outDims(look.aspect, 1080);
  useEffect(() => { if (status === 'live') setMet(true); }, [status]);
  const link = `${location.origin}/j/${roomId}`, share = async () => { if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'Join me in the photobooth', url: link }); return; } catch { /* copy instead */ } } b.say(await copy(link) ? 'Link copied' : link); };
  const backgrounds = useMemo<Item[]>(() => roomId ? [...BACKGROUNDS, { id: 'camera', name: 'Your own rooms' }] : [{ id: 'camera', name: 'Your own room' }, ...BACKGROUNDS], [roomId]);
  const pose = !!roomId && look.bg.id !== 'camera', idea = IDEAS.find(i => i.id === look.idea) ?? IDEAS[0], { refit } = b;
  useEffect(() => { if (flow === 'pose') refit(); }, [flow, refit]);
  const shoot = () => { const o = { count: layout.n, gap: 5200, wait: 3400, layout: layout.id }; if (b.room.current) b.room.current.shoot(o); else void b.shoot({ ...o, id: uid() + uid(), by: 0, at: Date.now() + 4000 }); };
  const stage = (swipe: ((d: 1 | -1) => void) | undefined, over: ReactNode) => <Live canvas={b.canvas} ratio={d.w / d.h} onSwipe={swipe}>{over}
    {phase === 'idle' && look.bg.id !== 'camera' && (b.segError ? <div className="hint top">{b.segError}</div> : !b.segReady ? <div className="hint top">Getting the cut-out ready…</div> : !b.me.fit ? <div className="hint top">Step into view</div> : flow === 'pose' && b.tip ? <div className="hint top">{TIPS[b.tip]}</div> : null)}</Live>;

  let view = 'booth', body: ReactNode;
  if (ENDED[status] && roomId) body = <div className="centre"><h1>{ENDED[status]}</h1><div className="row"><button className="btn pink big" onClick={onLeave}>Start again</button></div></div>;
  else if (b.reset || b.engineError) body = <div className="centre"><h1>{b.reset ? 'Your graphics were reset' : 'The booth cannot start here'}</h1><p>{b.engineError || 'Reload to carry on. If the picture stays empty afterwards, restart your browser.'}</p><div className="row"><button className="btn pink big" onClick={() => location.reload()}>Reload</button></div></div>;
  else if (phase !== 'idle') {
    body = <><h1 className="quiet-title">{phase === 'working' ? 'Developing your photos…' : `Photo ${Math.min(b.total, b.taken.length + 1)} of ${b.total}`}</h1><div className="shooting">{stage(undefined, <>{b.tick > 0 && <div className="tick" key={b.tick} aria-live="assertive">{b.tick}</div>}{b.flash > 0 && <div className="flash" key={'f' + b.flash} />}{phase === 'working' && <div className="working" />}</>)}
      <div className="side" style={{ '--n': b.total, '--r': d.w / d.h } as React.CSSProperties}>{Array.from({ length: b.total }, (_, i) => <div key={i}>{b.taken[i] && <Shot src={b.taken[i]} from={b.canvas} n={i + 1} />}</div>)}</div></div></>;
  } else if (result) {
    view = 'done';
    body = <div className="thanks"><div><h1>Thank you, {joinNames(result.names)}!</h1><p>Your {result.strip ? 'strip' : 'grid'} is ready. We don't keep a copy, so download it before you close this page.</p>
      <div className="row"><a className="btn pink big" href={result.url} download={`dedbooth-${result.names.join('-').replace(/[^\p{L}\p{N}-]+/gu, '')}-${new Date().toISOString().slice(0, 10)}.jpg`}><Icon n="down" />Download</a><button className="btn quiet big" onClick={() => { b.setResult(null); set({ flow: 'format' }); }}>Take another</button></div></div><img src={result.url} alt="Your finished print" /></div>;
  } else if (!met) {
    body = <div className="centre"><h1>{you === 0 && status !== 'connecting' ? 'Send this link to your person' : 'Connecting you both…'}</h1>{you === 0 && !here ? <><code className="link">{link}</code><div className="row"><button className="btn pink big" onClick={share}><Icon n="link" />Copy link</button><button className="btn quiet" onClick={onAlone}>Go in alone instead</button></div><p role="status">Waiting for them to join. This moves on by itself.</p></> : <p role="status">{here ? `${partner!.name} is here. Starting the video…` : 'Waiting for the host to come back.'}</p>}</div>;
  } else if (flow === 'effect') body = <Swiper key="e" title="Swipe to an effect" items={FILTERS} value={look.filter} onPick={filter => set({ filter, amount: 1 })} thumb={f => <FilterThumb id={f.id} />} stage={stage} action="Use this effect" onDone={() => set({ flow: 'background' })} onBack={() => set({ flow: 'format' })} />;
  else if (flow === 'background') body = <Swiper key="b" title="Swipe to a background" items={backgrounds} value={look.bg.id} onPick={id => set({ bg: newBg(id), bg2: null })} thumb={x => <span className="thumb own">{x.id === 'camera' ? <Icon n="camera" /> : <img src={bgThumb(x.id)} alt="" loading="lazy" />}</span>} stage={stage} action={pose ? 'Use this background' : 'Start the timer'} onDone={() => pose ? set({ flow: 'pose' }) : shoot()} onBack={() => set({ flow: 'effect' })} />;
  else if (flow === 'pose' && pose) body = <><h1>Get together</h1>{stage(undefined, null)}
    <p className="how" aria-live="polite">{idea.how}</p><div className="ideas" role="group" aria-label="Pose ideas">{IDEAS.map(i => <button key={i.id} aria-pressed={i.id === idea.id} onClick={() => set({ idea: i.id })}>{i.name}</button>)}</div>
    <div className="row next"><button className="btn quiet" onClick={() => set({ flow: 'background' })}>Back</button><button className="btn quiet" onClick={() => set({ front: look.front ? 0 : 1 })}>Swap who's in front</button><button className="btn pink big" onClick={shoot}>Start the timer</button></div></>;
  else body = <><h1>Strip or grid?</h1><div className="formats">{([['Strips', true], ['Grids', false]] as const).map(([g, strip]) => <section key={g}><h2>{g}</h2><div>{LAYOUTS.filter(l => l.strip === strip).map(l => { const a = arrange(l); return <button key={l.id} aria-pressed={layout.id === l.id} onClick={() => set({ layout: l.id, flow: 'effect' })}><span className="mini-sheet" style={{ aspectRatio: 1 / a.h }}>{a.cells.map((r, i) => <i key={i} style={{ left: r.x * 100 + '%', width: r.w * 100 + '%', top: r.y / a.h * 100 + '%', height: r.h / a.h * 100 + '%' }} />)}</span><b>{l.n} photos</b></button>; })}</div></section>)}</div></>;

  return <main className={`guide session ${view}`}><video ref={b.mine} className="feed" muted playsInline /><video ref={b.theirs} className="feed" muted playsInline />
    <header><span className="wordmark">DEDBOOTH</span><span className="chip on"><i />Camera on</span>{roomId && met && <span className={'chip ' + (status === 'live' ? 'on' : 'wait')} role="status"><i />{here ? (status === 'live' ? `With ${partner!.name}` : `Reconnecting to ${partner!.name}…`) : 'The other person left'}</span>}<nav><button className="textbtn" onClick={onLeave}>Leave</button></nav></header>
    {body}</main>;
}
