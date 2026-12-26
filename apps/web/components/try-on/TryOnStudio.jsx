'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { formatKesNumber } from '@optex/ui/lib/format';
import { useCart } from '@/context/CartContext';
import { tryOnHref } from '@/lib/tryon';
import { createFaceLandmarker, drawFrame, poseFromLandmarks, smoothPose } from './face-tracking';

/**
 * The virtual try-on (SOW Phase 3): a 2D frame overlay on the shopper's face.
 *
 * Modes
 *   intro   — privacy note + "Use my camera" / "Upload a photo". The camera is
 *             never requested until the shopper asks for it.
 *   camera  — live selfie view; MediaPipe tracks the face every video frame.
 *   photo   — a photo the shopper picked, tracked once. Also the fallback when
 *             the camera is denied, missing or unsupported.
 *
 * Both modes draw into one <canvas>, so the snapshot is exactly what is shown.
 * The frame can be nudged by dragging (or the arrow keys) and resized with the
 * slider; if no face is found it is placed in the middle for manual fitting.
 */

const FACE_LOST_AFTER = 12; // video frames without a face before hiding the frame
const MAX_PHOTO_SIDE = 1280;

function cameraErrorKind(err) {
  const name = err?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError')
    return 'denied';
  return 'unavailable';
}

const CAMERA_MESSAGES = {
  denied: {
    title: 'Camera access is blocked',
    body: 'You can allow the camera for this site in your browser settings and try again, or upload a photo instead.',
  },
  unavailable: {
    title: 'No camera available',
    body: 'We could not start a camera on this device. Upload a photo of your face instead.',
  },
  unsupported: {
    title: 'Camera not supported here',
    body: 'This browser cannot share a camera with the page. Upload a photo of your face instead.',
  },
};

export default function TryOnStudio({ frames, initialSlug }) {
  const { addToCart } = useCart();

  const [mode, setMode] = useState('intro'); // intro | starting | camera | photo
  const [cameraError, setCameraError] = useState(null); // denied | unavailable | unsupported
  const [engine, setEngine] = useState('idle'); // idle | loading | ready | error
  const [faceFound, setFaceFound] = useState(null); // null = not checked yet
  const [slug, setSlug] = useState(initialSlug);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [cartStatus, setCartStatus] = useState('idle'); // idle | adding | added
  const [photoUrl, setPhotoUrl] = useState(null);
  const [photoFailed, setPhotoFailed] = useState(false);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const fileRef = useRef(null);
  const streamRef = useRef(null);
  const cameraRequestRef = useRef(0);
  const rafRef = useRef(0);
  const videoLandmarkerRef = useRef(null);
  const imageLandmarkerRef = useRef(null);
  const poseRef = useRef(null);
  const missedRef = useRef(0);
  const lastVideoTimeRef = useRef(-1);
  const frameImagesRef = useRef(new Map());
  const photoRef = useRef(null); // { img, pose }
  const drawnWidthRef = useRef(0);
  const dragRef = useRef(null);
  // The render loop reads the live controls through refs so changing a frame
  // or the size does not tear down and restart the camera loop.
  const controlsRef = useRef({ slug, scale, offset });
  controlsRef.current = { slug, scale, offset };

  const frame = frames.find((f) => f.slug === slug) ?? null;

  // ── frame images ──────────────────────────────────────────────────────────
  const getFrameImage = useCallback((f) => {
    if (!f) return null;
    const cache = frameImagesRef.current;
    let img = cache.get(f.slug);
    if (!img) {
      img = new window.Image();
      img.decoding = 'async';
      img.src = f.asset.src;
      cache.set(f.slug, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  }, []);

  const frameRef = useRef(frame);
  frameRef.current = frame;

  /** Overlay the selected frame at `pose`, if its image has loaded. */
  const overlay = useCallback(
    (ctx, pose) => {
      const f = frameRef.current;
      const img = getFrameImage(f);
      if (!f || !img || !pose) return;
      const { scale: s, offset: o } = controlsRef.current;
      drawnWidthRef.current = drawFrame(ctx, img, f.asset, pose, s, o);
    },
    [getFrameImage],
  );

  // ── the permission policy is per document ──────────────────────────────────
  // Arriving here by a client-side navigation keeps the previous page's
  // `camera=()` policy (see next.config.js). Reload once to pick up ours.
  useEffect(() => {
    const fp = document.featurePolicy;
    if (fp && typeof fp.allowsFeature === 'function' && !fp.allowsFeature('camera')) {
      if (!sessionStorage.getItem('optex:tryon-reloaded')) {
        sessionStorage.setItem('optex:tryon-reloaded', '1');
        window.location.reload();
      }
    } else {
      sessionStorage.removeItem('optex:tryon-reloaded');
    }
  }, []);

  // ── engine ────────────────────────────────────────────────────────────────
  const ensureLandmarker = useCallback(async (kind) => {
    const ref = kind === 'VIDEO' ? videoLandmarkerRef : imageLandmarkerRef;
    if (ref.current) return ref.current;
    setEngine('loading');
    try {
      ref.current = await createFaceLandmarker(kind);
      setEngine('ready');
      return ref.current;
    } catch (err) {
      console.error('[try-on] face tracking failed to load:', err);
      setEngine('error');
      return null;
    }
  }, []);

  // ── camera ────────────────────────────────────────────────────────────────
  const stopCamera = useCallback(() => {
    cameraRequestRef.current += 1; // a permission question still open is void
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setPhotoFailed(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('unsupported');
      setMode('intro');
      return;
    }
    setMode('starting');
    cameraRequestRef.current += 1;
    const request = cameraRequestRef.current;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch (err) {
      if (request !== cameraRequestRef.current) return;
      setCameraError(cameraErrorKind(err));
      setMode('intro');
      return;
    }
    // The shopper left, or picked a photo, while the browser was still asking:
    // the camera must not stay on.
    if (request !== cameraRequestRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    streamRef.current = stream;
    poseRef.current = null;
    missedRef.current = 0;
    setFaceFound(null);
    setOffset({ x: 0, y: 0 });
    setMode('camera');
  }, []);

  // Attach the stream and run the render loop while in camera mode.
  useEffect(() => {
    if (mode !== 'camera') return undefined;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const stream = streamRef.current;
    if (!video || !canvas || !stream) return undefined;
    let cancelled = false;
    video.srcObject = stream;
    video.play().catch(() => {});
    ensureLandmarker('VIDEO');

    const ctx = canvas.getContext('2d');
    const loop = () => {
      if (cancelled) return;
      if (video.readyState >= 2 && video.videoWidth) {
        const W = video.videoWidth;
        const H = video.videoHeight;
        if (canvas.width !== W || canvas.height !== H) {
          canvas.width = W;
          canvas.height = H;
        }
        // Selfie view: mirror the picture, then draw the frame un-mirrored so
        // any print on it reads the right way round.
        ctx.save();
        ctx.translate(W, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, 0, 0, W, H);
        ctx.restore();

        const landmarker = videoLandmarkerRef.current;
        if (landmarker && video.currentTime !== lastVideoTimeRef.current) {
          lastVideoTimeRef.current = video.currentTime;
          try {
            const res = landmarker.detectForVideo(video, performance.now());
            const lm = res.faceLandmarks?.[0];
            if (lm) {
              poseRef.current = smoothPose(poseRef.current, poseFromLandmarks(lm, W, H, true));
              if (missedRef.current >= FACE_LOST_AFTER || missedRef.current === -1)
                setFaceFound(true);
              missedRef.current = 0;
            } else if (++missedRef.current === FACE_LOST_AFTER) {
              poseRef.current = null;
              setFaceFound(false);
            }
          } catch (err) {
            console.error('[try-on] detection error:', err);
          }
        }
        if (poseRef.current) overlay(ctx, poseRef.current);
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    missedRef.current = -1;
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafRef.current);
    };
  }, [mode, ensureLandmarker, overlay]);

  // Release everything on unmount.
  useEffect(
    () => () => {
      stopCamera();
      videoLandmarkerRef.current?.close();
      imageLandmarkerRef.current?.close();
    },
    [stopCamera],
  );

  useEffect(() => () => photoUrl && URL.revokeObjectURL(photoUrl), [photoUrl]);

  // ── photo ─────────────────────────────────────────────────────────────────
  const renderPhoto = useCallback(() => {
    const canvas = canvasRef.current;
    const photo = photoRef.current;
    if (!canvas || !photo) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(photo.img, 0, 0, canvas.width, canvas.height);
    overlay(ctx, photo.pose);
  }, [overlay]);

  async function onPhotoChosen(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoFailed(false);
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      URL.revokeObjectURL(url);
      setPhotoFailed(true);
      return;
    }
    // Only now: a photo that does not open leaves the live view as it was.
    stopCamera();
    setPhotoUrl(url);
    const k = Math.min(1, MAX_PHOTO_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const W = Math.round(img.naturalWidth * k);
    const H = Math.round(img.naturalHeight * k);
    // Fallback placement: centred, upper half, for manual fitting.
    photoRef.current = { img, pose: { cx: W / 2, cy: H * 0.42, width: W * 0.55, angle: 0 } };
    setOffset({ x: 0, y: 0 });
    setFaceFound(null);
    setMode('photo');

    // Wait for the canvas to mount, size it, then track the face once.
    requestAnimationFrame(async () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = W;
      canvas.height = H;
      renderPhoto();
      const landmarker = await ensureLandmarker('IMAGE');
      if (!landmarker || photoRef.current?.img !== img) {
        setFaceFound(false);
        return;
      }
      try {
        const lm = landmarker.detect(img).faceLandmarks?.[0];
        if (lm) photoRef.current.pose = poseFromLandmarks(lm, W, H, false);
        setFaceFound(Boolean(lm));
      } catch (err) {
        console.error('[try-on] photo detection error:', err);
        setFaceFound(false);
      }
      renderPhoto();
    });
  }

  // A photo is a still: redraw when the frame or the controls change.
  useEffect(() => {
    if (mode !== 'photo') return undefined;
    renderPhoto();
    const f = frames.find((x) => x.slug === slug);
    const img = f && frameImagesRef.current.get(f.slug);
    if (img && !img.complete) {
      img.addEventListener('load', renderPhoto, { once: true });
      return () => img.removeEventListener('load', renderPhoto);
    }
    return undefined;
  }, [mode, slug, scale, offset, renderPhoto, frames]);

  // Preload the selected frame (and keep the URL shareable).
  useEffect(() => {
    if (!frame) return;
    getFrameImage(frame);
    window.history.replaceState(null, '', tryOnHref(frame.slug));
    setCartStatus('idle');
  }, [frame, getFrameImage]);

  // ── nudging ───────────────────────────────────────────────────────────────
  function canvasScale() {
    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    return rect && rect.width ? canvas.width / rect.width : 1;
  }

  function onPointerDown(e) {
    if (mode !== 'camera' && mode !== 'photo') return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, start: offset };
  }
  function onPointerMove(e) {
    const d = dragRef.current;
    const w = drawnWidthRef.current;
    if (!d || !w) return;
    const k = canvasScale() / w;
    setOffset({
      x: d.start.x + (e.clientX - d.x) * k,
      y: d.start.y + (e.clientY - d.y) * k,
    });
  }
  function onPointerUp() {
    dragRef.current = null;
  }
  function onKeyDown(e) {
    const step = e.shiftKey ? 0.05 : 0.01;
    const moves = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    setOffset((o) => ({ x: o.x + m[0], y: o.y + m[1] }));
  }

  // ── actions ───────────────────────────────────────────────────────────────
  function snapshot() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `optex-try-on-${slug ?? 'frame'}.jpg`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      'image/jpeg',
      0.92,
    );
  }

  async function onAddToCart() {
    const p = frame?.product;
    if (!p || cartStatus === 'adding') return;
    setCartStatus('adding');
    try {
      const added = await addToCart({
        id: p.id,
        title: p.name,
        price: String(p.price_kes),
        image: p.image,
        quantity: 1,
        brand: p.brand,
      });
      setCartStatus(added ? 'added' : 'idle');
    } catch {
      setCartStatus('idle');
    }
  }

  function backToStart() {
    stopCamera();
    photoRef.current = null;
    setPhotoUrl(null);
    setPhotoFailed(false);
    setFaceFound(null);
    setMode('intro');
  }

  const live = mode === 'camera' || mode === 'photo';
  const outOfStock =
    frame?.product?.available_stock !== null &&
    frame?.product?.available_stock !== undefined &&
    Number(frame.product.available_stock) <= 0;

  let status = '';
  if (live && engine === 'loading') status = 'Loading face tracking…';
  else if (live && engine === 'error')
    status = 'Face tracking could not load. Drag the frame into place.';
  else if (mode === 'camera' && faceFound === false)
    status = 'Looking for your face… face the camera in good light.';
  else if (mode === 'photo' && faceFound === false)
    status = 'We could not find a face in this photo. Drag the frame into place.';

  if (!frames.length) {
    return (
      <p className="rounded-[16px] bg-white p-6 text-[#4A4A5A]">
        No frames are available for try-on right now.{' '}
        <Link href="/shop" className="text-brand-blue font-semibold underline">
          Browse the shop
        </Link>
        .
      </p>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      {/* ── stage ─────────────────────────────────────────────────────────── */}
      <section aria-label="Try-on view" className="min-w-0">
        <div className="relative overflow-hidden rounded-[24px] bg-[#1A1A2E]">
          <video ref={videoRef} className="hidden" playsInline muted aria-hidden="true" />

          {live || mode === 'starting' ? (
            <>
              <canvas
                ref={canvasRef}
                className="mx-auto block h-auto max-h-[75vh] w-full cursor-grab touch-none object-contain active:cursor-grabbing"
                role="img"
                aria-label={
                  frame
                    ? `Preview of ${frame.name} on your face. Drag or use the arrow keys to adjust the position.`
                    : 'Try-on preview'
                }
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
                tabIndex={0}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onKeyDown={onKeyDown}
              />
              {mode === 'starting' && (
                <p
                  className="absolute inset-0 flex items-center justify-center text-white/90"
                  role="status"
                >
                  Waiting for camera permission…
                </p>
              )}
              {status && (
                <p
                  className="absolute inset-x-3 top-3 rounded-full bg-black/60 px-4 py-2 text-center text-[14px] text-white"
                  role="status"
                  aria-live="polite"
                >
                  {status}
                </p>
              )}
            </>
          ) : (
            <IntroPanel
              cameraError={cameraError}
              onCamera={startCamera}
              onUpload={() => fileRef.current?.click()}
            />
          )}
        </div>

        <input
          ref={fileRef}
          id="tryon-photo"
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label="Upload a photo of your face"
          onChange={onPhotoChosen}
        />

        {photoFailed && (
          <p
            role="alert"
            className="mt-4 rounded-[14px] border border-red-200 bg-red-50 px-4 py-3 text-[14px] font-medium text-red-700"
          >
            We could not open that file as a photo. Please choose a JPG or PNG photo.
          </p>
        )}

        {live && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" onClick={snapshot} className={primaryBtn}>
              Download snapshot
            </button>
            <button
              type="button"
              onClick={() => setOffset({ x: 0, y: 0 })}
              className={secondaryBtn}
            >
              Reset position
            </button>
            {mode === 'photo' ? (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className={secondaryBtn}
              >
                Use another photo
              </button>
            ) : (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className={secondaryBtn}
              >
                Upload a photo instead
              </button>
            )}
            <button type="button" onClick={backToStart} className={linkBtn}>
              {mode === 'camera' ? 'Stop camera' : 'Start over'}
            </button>
          </div>
        )}

        {/* ── frame carousel ─────────────────────────────────────────────── */}
        <h2 className="text-brand-dark mb-3 mt-6 text-[18px] font-bold" style={headingFont}>
          Choose a frame
        </h2>
        <ul className="flex snap-x gap-3 overflow-x-auto pb-3" aria-label="Frames to try on">
          {frames.map((f) => (
            <li key={f.slug} className="shrink-0 snap-start">
              <button
                type="button"
                onClick={() => setSlug(f.slug)}
                aria-pressed={f.slug === slug}
                aria-label={f.name}
                title={f.name}
                className={`flex h-[84px] w-[136px] items-center justify-center rounded-[14px] border-2 bg-white p-2 transition-colors ${
                  f.slug === slug
                    ? 'border-brand-blue shadow-md'
                    : 'border-transparent hover:border-[#D4D4D4]'
                }`}
              >
                <Image
                  src={f.asset.src}
                  alt=""
                  width={120}
                  height={Math.round((120 * f.asset.height) / f.asset.width)}
                  className="h-auto max-h-[64px] w-auto max-w-[120px]"
                  unoptimized
                />
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* ── details + controls ────────────────────────────────────────────── */}
      <aside className="flex flex-col gap-5 rounded-[24px] bg-white p-6 shadow-sm lg:self-start">
        {frame && (
          <div>
            {frame.brand && (
              <p className="text-[13px] font-semibold uppercase tracking-wider text-[#717182]">
                {frame.brand}
              </p>
            )}
            <p className="text-brand-dark text-[20px] font-bold leading-snug" style={headingFont}>
              {frame.name}
            </p>
            {frame.product && (
              <p className="text-brand-blue mt-1 text-[22px] font-bold">
                KES {formatKesNumber(frame.product.price_kes)}
              </p>
            )}
          </div>
        )}

        <div>
          <label
            htmlFor="tryon-size"
            className="mb-2 block text-[14px] font-semibold text-[#0A0A0A]"
          >
            Frame size
          </label>
          <input
            id="tryon-size"
            type="range"
            min="0.8"
            max="1.25"
            step="0.01"
            value={scale}
            onChange={(e) => setScale(Number(e.target.value))}
            aria-valuetext={`${Math.round(scale * 100)} percent`}
            className="accent-brand-blue w-full"
          />
          <div className="flex justify-between text-[12px] text-[#717182]" aria-hidden="true">
            <span>Smaller</span>
            <span>Larger</span>
          </div>
        </div>

        {frame?.product ? (
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={onAddToCart}
              disabled={outOfStock || cartStatus === 'adding'}
              className={`${primaryBtn} w-full disabled:cursor-not-allowed disabled:opacity-60`}
            >
              {outOfStock
                ? 'Out of stock'
                : cartStatus === 'adding'
                  ? 'Adding…'
                  : cartStatus === 'added'
                    ? 'Added to cart'
                    : 'Add to cart'}
            </button>
            <p className="m-0 text-[14px]" aria-live="polite">
              {cartStatus === 'added' && (
                <Link href="/cart" className="text-brand-blue font-semibold underline">
                  View cart
                </Link>
              )}
            </p>
            <Link
              href={`/product/${frame.slug}`}
              className="text-brand-blue text-[15px] font-semibold underline"
            >
              View frame details
            </Link>
          </div>
        ) : frame ? (
          <p className="text-[14px] text-[#717182]">
            Price and ordering are unavailable right now. Please try again shortly.
          </p>
        ) : null}

        <p className="border-t border-[#EEE] pt-4 text-[13px] leading-relaxed text-[#717182]">
          Processed on your device; nothing is uploaded. The overlay is a guide to style and
          proportion. For an exact fit, book an eye test and fitting in branch.
        </p>
      </aside>
    </div>
  );
}

function IntroPanel({ cameraError, onCamera, onUpload }) {
  const err = cameraError ? CAMERA_MESSAGES[cameraError] : null;
  return (
    <div className="flex min-h-[420px] flex-col items-center justify-center gap-5 px-6 py-12 text-center text-white lg:min-h-[520px]">
      <svg
        width="56"
        height="56"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="6.5" cy="13" r="3.5" />
        <circle cx="17.5" cy="13" r="3.5" />
        <path d="M10 13h4M3 13V9l2-3M21 13V9l-2-3" />
      </svg>
      {err ? (
        <div role="alert" className="max-w-[460px]">
          <h2 className="mb-2 text-[22px] font-bold" style={headingFont}>
            {err.title}
          </h2>
          <p className="text-white/80">{err.body}</p>
        </div>
      ) : (
        <div className="max-w-[460px]">
          <h2 className="mb-2 text-[22px] font-bold" style={headingFont}>
            Try frames on with your camera
          </h2>
          <p className="text-white/80">
            We will ask for permission to use your camera. Your camera feed and any photo you choose
            are processed on your device, nothing is uploaded or stored.
          </p>
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-3">
        {cameraError !== 'unsupported' && (
          <button
            type="button"
            onClick={onCamera}
            className={
              err
                ? secondaryOnDark
                : 'text-brand-blue rounded-full bg-white px-6 py-3 font-semibold hover:bg-gray-100'
            }
          >
            {err ? 'Try the camera again' : 'Use my camera'}
          </button>
        )}
        <button
          type="button"
          onClick={onUpload}
          className={
            err
              ? 'text-brand-blue rounded-full bg-white px-6 py-3 font-semibold hover:bg-gray-100'
              : secondaryOnDark
          }
        >
          Upload a photo
        </button>
      </div>
    </div>
  );
}

const headingFont = { fontFamily: 'var(--font-montserrat), sans-serif' };
const primaryBtn =
  'bg-brand-blue rounded-full px-6 py-3 text-[15px] font-semibold text-white transition-colors hover:bg-[#232678]';
const secondaryBtn =
  'border-brand-blue text-brand-blue rounded-full border-[1.6px] bg-white px-5 py-[10px] text-[15px] font-semibold hover:bg-[#2E3192]/5';
const linkBtn = 'text-[15px] font-semibold text-[#717182] underline hover:text-[#0A0A0A]';
const secondaryOnDark =
  'rounded-full border-[1.6px] border-white/70 px-6 py-3 font-semibold text-white hover:bg-white/10';
