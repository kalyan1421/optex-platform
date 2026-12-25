const SEED_MAP = {
  'classic_aviator.png': '/images/classic_aviator.webp',
  'executive_pro.png': '/images/executive_pro.webp',
  'retro_round.png': '/images/retro_round.webp',
};

/**
 * Shown for a product with no usable image. A neutral outline rather than a
 * real product photo: the fallback used to be Executive Pro's photo, so every
 * imageless product was displayed as Executive Pro.
 */
/**
 * Remote hosts `next.config.js` lets next/image load. Anything else (e.g. the
 * retired lens2cart.com reference photos still on old order lines) would make
 * next/image throw, so it is swapped for the placeholder instead.
 */
const ALLOWED_REMOTE =
  /^https?:\/\/([^/]+\.supabase\.(co|in)|images\.unsplash\.com|(127\.0\.0\.1|localhost):54321)(\/|$)/;

function isAllowedRemoteImage(url) {
  return ALLOWED_REMOTE.test(url);
}

export const PRODUCT_PLACEHOLDER = '/images/product-placeholder.svg';

/**
 * Resolve a single raw stored image path to a displayable URL.
 *
 * Seed products use `/seed/<name>.png` paths in storage; map those to the
 * equivalent `public/` asset so dev works without uploading to the bucket.
 * Real catalog images are full `https://` Supabase Storage URLs.
 *
 * The single-path variant of `getProductImageUrl`, extracted so callers that
 * only have one raw path in hand (the cart API returns `product.image`, not
 * the full `images` array) don't have to fake a `{ images: [path] }` wrapper
 * to reuse this logic. `next/image` needs this resolution to have actually
 * happened — an un-mapped `/seed/*.png` path 404s and, unlike a plain `<img>`
 * silently failing, Next's optimizer surfaces it as a loud server error.
 */
export function resolveImageUrl(img, fallback = PRODUCT_PLACEHOLDER) {
  if (!img) return fallback;
  if (img.startsWith('http')) return isAllowedRemoteImage(img) ? img : fallback;
  // Photos shipped with the storefront itself (contract C10): served from
  // apps/web/public, same origin, so next/image can optimise them as-is.
  // Anything that needs an absolute URL (JSON-LD, emails) prefixes siteUrl().
  if (img.startsWith('/products/') || img.startsWith('/images/')) return img;
  if (img.startsWith('/seed/')) {
    const name = img.replace('/seed/', '');
    return SEED_MAP[name] ?? fallback;
  }
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  return `${base}/storage/v1/object/public/product-images${img}`;
}

/**
 * SPEC-12 B: an uploaded image's resized WebP copy. Uploads since migration
 * 0099 store the 1200 px copy in `images[]` and every size in
 * `product.image_variants[mainUrl]` (`1200`, `800`, `400`, `200`). Anything
 * without an entry (the owner frames under /products/, seed images) is
 * returned as it is.
 *
 * @param {object} product
 * @param {string | null | undefined} img  one entry of `product.images`
 * @param {'1200' | '800' | '400' | '200'} [size]  omit for the main image
 */
export function productImageVariant(product, img, size) {
  if (!img || !size) return img;
  return product?.image_variants?.[img]?.[size] ?? img;
}

/**
 * Resolve a product's first catalogue image to a displayable URL. Pass a
 * `size` where the slot is small: `'400'` for cards, `'200'` for thumbnails.
 */
export function getProductImageUrl(product, fallback = PRODUCT_PLACEHOLDER, size) {
  const first = product?.images?.[0];
  return resolveImageUrl(productImageVariant(product, first, size), fallback);
}
