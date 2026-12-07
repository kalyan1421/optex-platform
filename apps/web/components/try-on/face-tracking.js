/**
 * Face tracking + frame placement for the virtual try-on.
 *
 * MediaPipe Face Landmarker (478 landmarks) runs fully in the browser: the WASM
 * runtime is self-hosted under /mediapipe/wasm (copied from node_modules at
 * build time) and the model under /mediapipe/face_landmarker.task. Nothing
 * about the camera feed or a chosen photo leaves the device.
 *
 * `@mediapipe/tasks-vision` is imported dynamically, so its ~150 KB of JS (and
 * the 15 MB WASM it fetches) load only when a shopper actually starts a try-on.
 */

const WASM_BASE = '/mediapipe/wasm';
const MODEL = '/mediapipe/face_landmarker.task';

// Landmark indices (MediaPipe canonical face mesh). "Right"/"left" are the
// subject's own, so in an un-mirrored image the right eye is on screen-left.
const RIGHT_EYE_OUTER = 33;
const RIGHT_EYE_INNER = 133;
const LEFT_EYE_INNER = 362;
const LEFT_EYE_OUTER = 263;

/**
 * Frame width as a multiple of the outer-eye-corner span. Adult outer canthal
 * distance is ~90 mm and a typical frame front ~135-145 mm; the overlays are
 * trimmed to the frame front (temple stubs included), hence a little over 1.5.
 * The size slider scales this.
 */
export const FRAME_TO_EYE_SPAN = 1.6;

let filesetPromise = null;

async function loadVision() {
  const vision = await import('@mediapipe/tasks-vision');
  if (!filesetPromise) {
    filesetPromise = vision.FilesetResolver.forVisionTasks(WASM_BASE).catch((err) => {
      filesetPromise = null;
      throw err;
    });
  }
  return { vision, fileset: await filesetPromise };
}

/** @param {'VIDEO' | 'IMAGE'} runningMode */
export async function createFaceLandmarker(runningMode) {
  const { vision, fileset } = await loadVision();
  const options = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode,
    numFaces: 1,
  });
  try {
    return await vision.FaceLandmarker.createFromOptions(fileset, options('GPU'));
  } catch {
    // No WebGL2 / GPU delegate (older phones, some headless browsers).
    return vision.FaceLandmarker.createFromOptions(fileset, options('CPU'));
  }
}

/**
 * Where to draw the frame, in canvas pixels, from one face's landmarks.
 *
 * @param {{x:number,y:number,z:number}[]} lm normalised landmarks
 * @param {number} W canvas width
 * @param {number} H canvas height
 * @param {boolean} mirror the canvas shows the image flipped horizontally (selfie view)
 * @returns {{cx:number, cy:number, width:number, angle:number}}
 */
export function poseFromLandmarks(lm, W, H, mirror) {
  const P = (i) => ({
    x: (mirror ? 1 - lm[i].x : lm[i].x) * W,
    y: lm[i].y * H,
    // z shares x's scale in MediaPipe's normalised space.
    z: lm[i].z * W,
  });
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

  const rOuter = P(RIGHT_EYE_OUTER);
  const lOuter = P(LEFT_EYE_OUTER);
  const rEye = mid(rOuter, P(RIGHT_EYE_INNER));
  const lEye = mid(lOuter, P(LEFT_EYE_INNER));

  // 3D span, so turning the head (yaw) does not shrink the frame.
  const span = Math.hypot(lOuter.x - rOuter.x, lOuter.y - rOuter.y, lOuter.z - rOuter.z);
  const [a, b] = rEye.x <= lEye.x ? [rEye, lEye] : [lEye, rEye];
  return {
    cx: (rEye.x + lEye.x) / 2,
    cy: (rEye.y + lEye.y) / 2,
    width: span * FRAME_TO_EYE_SPAN,
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  };
}

/**
 * Exponential moving average over poses, to take the jitter out of per-frame
 * landmark noise without visible lag. `k` is the weight of the new sample.
 */
export function smoothPose(prev, next, k = 0.45) {
  if (!prev) return next;
  let da = next.angle - prev.angle;
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da < -Math.PI) da += 2 * Math.PI;
  return {
    cx: prev.cx + k * (next.cx - prev.cx),
    cy: prev.cy + k * (next.cy - prev.cy),
    width: prev.width + k * (next.width - prev.width),
    angle: prev.angle + k * da,
  };
}

/**
 * Draw one frame overlay.
 *
 * `asset` comes from lib/tryon-manifest.json. `eyeLine` is the fraction of the
 * overlay's height at which the pupils sit, so that point goes on the eye line.
 * `offset` is the shopper's drag nudge in units of the frame's width.
 *
 * @returns {number} the frame width drawn, in canvas pixels
 */
export function drawFrame(ctx, img, asset, pose, scale, offset) {
  const w = pose.width * scale;
  const h = (w * asset.height) / asset.width;
  ctx.save();
  ctx.translate(pose.cx, pose.cy);
  ctx.rotate(pose.angle);
  ctx.translate(offset.x * w, offset.y * w);
  if (asset.mode === 'multiply') {
    // Fallback for a frame whose cutout is not good enough: draw the original
    // white-background photo and let multiply make the white disappear.
    ctx.globalCompositeOperation = 'multiply';
    const { crop } = asset;
    ctx.drawImage(
      img,
      crop.x * img.naturalWidth,
      crop.y * img.naturalHeight,
      crop.w * img.naturalWidth,
      crop.h * img.naturalHeight,
      -w / 2,
      -asset.eyeLine * h,
      w,
      h,
    );
  } else {
    ctx.drawImage(img, -w / 2, -asset.eyeLine * h, w, h);
  }
  ctx.restore();
  return w;
}
