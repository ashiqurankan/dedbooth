import { useCallback, useEffect, useRef, useState } from 'react';

const why = (e: unknown) => {
  const n = (e as DOMException)?.name;
  if (!window.isSecureContext) return 'Browsers only allow the camera on secure pages. Open this site with https:// and try again.';
  if (n === 'NotAllowedError') return 'The camera is blocked for this site. Allow it from the icon beside the address bar, then try again.';
  if (n === 'NotFoundError') return 'No camera was found. Plug one in, or open this page on your phone.';
  if (n === 'NotReadableError') return 'Another app is using the camera. Close it and try again.';
  return 'The camera did not start. Try again, or pick a different camera.';
};
/** Camera that starts only when asked, and always stops when the page goes away. */
export function useCamera() {
  const [stream, setStream] = useState<MediaStream | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [devices, setDevices] = useState<MediaDeviceInfo[]>([]), [device, setDevice] = useState('');
  const cur = useRef<MediaStream | null>(null), turn = useRef(0);
  const stop = useCallback(() => { turn.current++; cur.current?.getTracks().forEach(t => t.stop()); cur.current = null; setStream(null); }, []);
  const start = useCallback(async (o: { deviceId?: string; facing?: 'user' | 'environment'; height?: number } = {}) => {
    const mine = ++turn.current; setBusy(true); setError('');
    const h = o.height ?? 720, video: MediaTrackConstraints = { width: { ideal: h * 16 / 9 }, height: { ideal: h }, frameRate: { ideal: 30 }, ...(o.deviceId ? { deviceId: { exact: o.deviceId } } : { facingMode: o.facing ?? 'user' }) };
    // Phones often refuse to open a second camera while the first is running.
    cur.current?.getTracks().forEach(t => t.stop());
    try {
      if (!navigator.mediaDevices) throw new Error('insecure');
      const s = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      if (mine !== turn.current) { s.getTracks().forEach(t => t.stop()); return null; }
      cur.current = s; setStream(s); setDevice(s.getVideoTracks()[0].getSettings().deviceId ?? '');
      s.getVideoTracks()[0].onended = () => { if (cur.current === s) { cur.current = null; setStream(null); setError('The camera was disconnected.'); } };
      setDevices((await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput')); return s;
    } catch (e) { if (mine === turn.current) { cur.current = null; setStream(null); setError(why(e)); } return null; } finally { if (mine === turn.current) setBusy(false); }
  }, []);
  useEffect(() => stop, [stop]);
  return { stream, error, busy, devices, device, start, stop };
}
export type Camera = ReturnType<typeof useCamera>;
