/**
 * Resolve a `products.images` value to a URL the admin panel can load.
 *
 * Contract C10: catalogue photos are served by the STOREFRONT at relative
 * paths like `/products/<slug>/front.webp`. Rendered as-is in the admin app,
 * a relative path resolves against the admin origin and 404s, so anything
 * starting with `/` is prefixed with `NEXT_PUBLIC_STOREFRONT_URL`.
 * Absolute URLs (Supabase Storage uploads, legacy http(s) links) pass through.
 *
 * Single helper on purpose: every place the admin renders a product image
 * goes through this, so the rule lives in one spot.
 */
const STOREFRONT_URL = (
  process.env.NEXT_PUBLIC_STOREFRONT_URL ||
  (process.env.NODE_ENV === 'production'
    ? 'https://optex-staging.vercel.app'
    : 'http://localhost:1112')
).replace(/\/+$/, '');

export function resolveProductImage(src: string | null | undefined): string {
  if (!src) return '';
  const value = src.trim();
  if (!value) return '';
  if (/^(https?:)?\/\//i.test(value) || value.startsWith('data:') || value.startsWith('blob:')) {
    return value;
  }
  if (value.startsWith('/')) return `${STOREFRONT_URL}${value}`;
  // A bare relative path ("products/x.webp") — treat it as storefront-rooted too.
  return `${STOREFRONT_URL}/${value}`;
}

/** Origin of the storefront, for the CSP `img-src` list. */
export const STOREFRONT_ORIGIN = STOREFRONT_URL;
