#!/usr/bin/env node
/**
 * Self-host MediaPipe's WASM runtime for the virtual try-on (/try-on).
 *
 * Copies the two runtime files of @mediapipe/tasks-vision (~15 MB, the exact
 * version in the lockfile) into public/mediapipe/wasm/ so the browser loads
 * them from our own origin: no third-party CDN in the CSP, and the runtime can
 * never drift from the JS bundle it pairs with. Generated, so gitignored; runs
 * before `next dev` and `next build`. The face model
 * (public/mediapipe/face_landmarker.task, 3.7 MB, Apache-2.0, from
 * storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/)
 * is not in the npm package and is committed instead.
 */
import { copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const entry = require.resolve('@mediapipe/tasks-vision');
const pkgDir = path.dirname(entry);
const dest = path.join(ROOT, 'public', 'mediapipe', 'wasm');

await mkdir(dest, { recursive: true });
for (const file of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  await copyFile(path.join(pkgDir, 'wasm', file), path.join(dest, file));
}
