import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import { newArms, read, type Reading } from './nearness';
import { files, inLine, shrink } from './segment';

/** Follows one person's arms and hands, on this device. Used only when two people share a picture. */
export class LivePose {
  now: Reading | null = null; failed = false; private ms = 20;
  private lm: PoseLandmarker | null = null; private c = document.createElement('canvas'); private arms = newArms(); private ts = 0; private last = -1; private missed = 0; private closed = false;
  constructor() {
    inLine(async () => {
      const { PoseLandmarker } = await import('@mediapipe/tasks-vision');
      return PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: '/models/pose_landmarker_lite.task', delegate: 'CPU' }, runningMode: 'VIDEO', numPoses: 1 });
    }).then(l => { if (this.closed) l.close(); else this.lm = l; }, e => { console.warn('pose', e); this.failed = true; }); // pictures still work, with whole bodies in front or behind
  }
  update(src: HTMLVideoElement | HTMLCanvasElement): Reading | null {
    const v = src instanceof HTMLVideoElement ? src : null, w = v ? v.videoWidth : src.width, h = v ? v.videoHeight : src.height;
    if (!this.lm || !w || (v && v.currentTime === this.last)) return this.now; if (v) this.last = v.currentTime;
    this.ts = Math.max(this.ts + 1, performance.now()); shrink(this.c, src, w, h, 448);
    const t0 = performance.now();
    try {
      const r = this.lm.detectForVideo(this.c, this.ts), got = r.landmarks[0] ? read(r.landmarks[0], r.worldLandmarks[0], w / h, this.arms) : null;
      if (got) { this.now = got; this.missed = 0; } else if (++this.missed > 8) this.now = null;
    } catch (e) { console.warn('pose', e); this.lm = null; this.now = null; this.failed = true; }
    this.ms = this.ms * .9 + (performance.now() - t0) * .1; document.documentElement.dataset.poseMs = this.ms.toFixed(1); return this.now;
  }
  close() { this.closed = true; try { this.lm?.close(); } catch { /* gone */ } this.lm = null; }
}
