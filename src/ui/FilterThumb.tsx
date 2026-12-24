import { useEffect, useRef, useState } from 'react';
import { filterThumb } from '../core/sample';
/** A filter on the sample scene, drawn when it scrolls into view. */
export function FilterThumb({ id }: { id: string }) {
  const [src, set] = useState(''), ref = useRef<HTMLSpanElement>(null);
  useEffect(() => { let on = true; const io = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) { io.disconnect(); filterThumb(id).then(u => on && set(u), () => { }); } }, { rootMargin: '200px' }); io.observe(ref.current!); return () => { on = false; io.disconnect(); }; }, [id]);
  return <span className="thumb" ref={ref}>{src && <img src={src} alt="" />}</span>;
}
