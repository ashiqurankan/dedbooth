import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
/** The live picture, as large as fits. One swipe reports one step, however far the finger travels. */
export function Live({ canvas, ratio, onSwipe, children }: { canvas: RefObject<HTMLCanvasElement>; ratio: number; onSwipe?(d: 1 | -1): void; children?: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null), from = useRef<number | null>(null), [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => { const o = outer.current!, fit = () => { const w = Math.min(o.clientWidth, o.clientHeight * ratio); setSize({ w, h: w / ratio }); }, r = new ResizeObserver(fit); r.observe(o); fit(); return () => r.disconnect(); }, [ratio]);
  return <div className="stage" ref={outer}><div className="stage-box" style={{ width: size.w, height: size.h }}
    onPointerDown={e => { if (!onSwipe || (e.target as HTMLElement).closest('button')) return; e.currentTarget.setPointerCapture(e.pointerId); from.current = e.clientX; }}
    onPointerMove={e => { if (from.current === null) return; const d = e.clientX - from.current; if (Math.abs(d) > Math.min(70, size.w * .12)) { from.current = null; onSwipe?.(d < 0 ? 1 : -1); } }}
    onPointerUp={() => (from.current = null)} onPointerCancel={() => (from.current = null)}><canvas ref={canvas} role="img" aria-label="Live picture" />{children}</div></div>;
}
