import { publicApi } from '@/lib/api-server';
import { getTryOnAsset, tryOnSlugs } from '@/lib/tryon';
import TryOnLoader from '@/components/try-on/TryOnLoader';

export const metadata = {
  title: 'Virtual Try-On | Optex Opticians',
  description:
    'See how Optex frames look on you, live from your camera or a photo. Processed on your device, nothing is uploaded.',
  alternates: { canonical: '/try-on' },
};

/** Fallback name for a frame whose product row could not be loaded. */
function nameFromSlug(slug) {
  return slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/**
 * Every frame that has a try-on overlay, joined with its catalogue row.
 *
 * Read per slug from the public (cacheable) product endpoint. A frame whose
 * product is missing or inactive is dropped; if the API cannot be reached at
 * all the overlays are still offered, just without price or Add to cart, so
 * the try-on itself never depends on the API being up.
 */
async function loadFrames() {
  const api = publicApi({ revalidate: 60, tags: ['catalogue'] });
  const slugs = tryOnSlugs();
  const rows = await Promise.all(
    slugs.map((slug) =>
      api.catalog.getProduct(slug).then(
        (p) => ({ slug, product: p }),
        (err) => ({ slug, product: null, missing: err?.status === 404 }),
      ),
    ),
  );
  return rows
    .filter((r) => !r.missing && (r.product === null || r.product.is_active !== false))
    .map(({ slug, product }) => ({
      slug,
      asset: getTryOnAsset(slug),
      name: product?.name ?? nameFromSlug(slug),
      brand: product?.brand ?? null,
      product: product
        ? {
            id: product.id,
            name: product.name,
            brand: product.brand,
            price_kes: product.price_kes,
            image: product.images?.[0] ?? `/products/${slug}/front.webp`,
            available_stock: product.available_stock ?? null,
          }
        : null,
    }));
}

export default async function TryOnPage(props) {
  const searchParams = await props.searchParams;
  const requested = typeof searchParams?.product === 'string' ? searchParams.product : null;
  const frames = await loadFrames();
  const initialSlug =
    requested && frames.some((f) => f.slug === requested) ? requested : (frames[0]?.slug ?? null);

  return (
    <div className="min-h-screen bg-[#F8F9FA] pb-[80px] pt-[32px]">
      <div className="mx-auto w-full max-w-[1240px] px-4 sm:px-6">
        <h1
          className="text-brand-dark mb-2 text-[28px] font-bold lg:text-[40px]"
          style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
        >
          Virtual Try-On
        </h1>
        <p className="mb-6 max-w-[720px] text-[15px] text-[#4A4A5A] lg:text-[17px]">
          See how our frames look on you, live from your camera or from a photo. Everything is
          processed on your device; nothing is uploaded.
        </p>
        <TryOnLoader frames={frames} initialSlug={initialSlug} />
      </div>
    </div>
  );
}
