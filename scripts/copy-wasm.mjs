// Serve MediaPipe's runtime from our own origin so camera processing never depends on a CDN.
import { cpSync, existsSync } from 'node:fs';
const from = 'node_modules/@mediapipe/tasks-vision/wasm';
if (existsSync(from)) cpSync(from, 'public/wasm', { recursive: true });
