#!/usr/bin/env node
/**
 * Generate the virtual try-on overlays.
 *
 *   pnpm --filter @optex/web tryon:cutouts
 *
 * For every frame photo at public/products/<slug>/front.webp (1200x1200, frame
 * front view on pure white, see migration 0055) this writes
 * public/products/<slug>/tryon.webp: the frame with the white background (and
 * the clear demo lenses, which photograph as white) turned into alpha, trimmed
 * to the frame and scaled to OUT_WIDTH.
 *
 * How the alpha is made. A pixel's "ink" is how far its darkest channel is from
 * white (255 - min(r, g, b)). Ink below LO is background, above HI is fully
 * frame, and a smoothstep in between gives a soft, anti-aliased edge instead of
 * a jagged threshold. The colour is then un-blended from white
 * (F = (C - (1 - a) * 255) / a) so the semi-transparent edge pixels do not
 * keep a white halo when drawn over a face.
 *
 * It also writes lib/tryon-manifest.json, which the storefront reads to know
 * which products can be tried on and where each frame's eye line sits. Both the
 * images and the manifest are committed; re-run after adding frame photos.
 *
 * A frame whose cutout looks wrong can be listed in MULTIPLY: it is then drawn
 * from the original front.webp with a multiply blend (white disappears, the
 * frame darkens the face slightly) instead of from the cutout.
 */
import { readdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRODUCTS = path.join(ROOT, 'public', 'products');
const MANIFEST = path.join(ROOT, 'lib', 'tryon-manifest.json');

const LO = 10; // ink at or below this is background
const HI = 70; // ink at or above this is solid frame
const OUT_WIDTH = 800;
const ALPHA_FLOOR = 0.04; // ignored when trimming (stray dust / JPEG noise)

/** Slugs to render with the multiply fallback instead of the cutout. */
const MULTIPLY = new Set([]);

function smoothstep(lo, hi, x) {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function cutout(slug) {
  const src = path.join(PRODUCTS, slug, 'front.webp');
  const { data, info } = await sharp(src)
    .flatten({ background: '#ffffff' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const out = Buffer.alloc(w * h * 4);

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const ink = 255 - Math.min(r, g, b);
      const a = smoothstep(LO, HI, ink);
      if (a > 0) {
        const unblend = (c) => Math.round(Math.min(255, Math.max(0, (c - (1 - a) * 255) / a)));
        out[i] = unblend(r);
        out[i + 1] = unblend(g);
        out[i + 2] = unblend(b);
        out[i + 3] = Math.round(a * 255);
      }
      if (a > ALPHA_FLOOR) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) throw new Error(`${slug}: no frame pixels found`);

  const pad = 4;
  const left = Math.max(0, minX - pad);
  const top = Math.max(0, minY - pad);
  const cw = Math.min(w, maxX + pad + 1) - left;
  const ch = Math.min(h, maxY + pad + 1) - top;

  // Eye line: the vertical middle of the bridge. The bridge is the opaque run
  // in the centre columns of the trimmed frame; the pupils sit a little below
  // it, near the vertical middle of the lens, so the anchor is weighted
  // towards the frame's middle (checked against a contact sheet of all 24).
  const cx = left + Math.round(cw / 2);
  let sum = 0;
  let n = 0;
  for (let x = cx - 6; x <= cx + 6; x++) {
    for (let y = top; y < top + ch; y++) {
      if (out[(y * w + x) * 4 + 3] > 128) {
        sum += y - top;
        n++;
      }
    }
  }
  const bridge = n ? sum / n / ch : 0.4;
  const eyeLine = Math.min(0.62, Math.max(0.35, 0.3 * bridge + 0.7 * 0.48));

  const outH = Math.round((ch / cw) * OUT_WIDTH);
  await sharp(out, { raw: { width: w, height: h, channels: 4 } })
    .extract({ left, top, width: cw, height: ch })
    .resize(OUT_WIDTH, outH)
    .webp({ quality: 88, alphaQuality: 100, effort: 6 })
    .toFile(path.join(PRODUCTS, slug, 'tryon.webp'));

  return {
    mode: MULTIPLY.has(slug) ? 'multiply' : 'cutout',
    src: MULTIPLY.has(slug) ? `/products/${slug}/front.webp` : `/products/${slug}/tryon.webp`,
    width: OUT_WIDTH,
    height: outH,
    eyeLine: Number(eyeLine.toFixed(3)),
    // For the multiply fallback: where the trimmed frame sits in front.webp.
    crop: {
      x: Number((left / w).toFixed(4)),
      y: Number((top / h).toFixed(4)),
      w: Number((cw / w).toFixed(4)),
      h: Number((ch / h).toFixed(4)),
    },
  };
}

const slugs = (await readdir(PRODUCTS, { withFileTypes: true }))
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

const manifest = {};
for (const slug of slugs) {
  if (!(await exists(path.join(PRODUCTS, slug, 'front.webp')))) continue;
  manifest[slug] = await cutout(slug);
  process.stdout.write(`${slug}  eyeLine=${manifest[slug].eyeLine}\n`);
}
await writeFile(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
process.stdout.write(
  `\n${Object.keys(manifest).length} overlays -> ${path.relative(ROOT, MANIFEST)}\n`,
);
