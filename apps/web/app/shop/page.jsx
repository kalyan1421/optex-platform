import Image from 'next/image';
import ShopBrowser from '@/components/shop/ShopBrowser';
import { publicApi, readForStaticPage } from '@/lib/api-server';

/**
 * /shop — Server Component (Wave 4).
 *
 * Was a `'use client'` page that shipped an empty grid and fetched the
 * catalogue from Supabase after hydration. A crawler saw no products, and a
 * visitor saw skeletons until the round-trip finished. Now the catalogue is
 * fetched on the server through the API and rendered into the initial HTML;
 * `ShopBrowser` takes over only the parts that need a browser.
 *
 * The read goes through `publicApi`, which sends no cookies — so Next caches
 * the response and this page is served from cache rather than re-fetched per
 * visitor. That caching is the actual deliverable of the render rewrite.
 */

export const metadata = {
  title: 'Shop Eyewear — Frames, Sunglasses & Lenses | Optex Opticians',
  description:
    'Browse eyewear at Optex Opticians Kenya — prescription frames, sunglasses and reading glasses, with M-Pesa checkout, branch pickup and countrywide delivery.',
  alternates: { canonical: '/shop' },
  openGraph: {
    title: 'Shop Eyewear | Optex Opticians',
    description:
      'Browse eyewear at Optex Opticians Kenya — prescription frames, sunglasses and reading glasses.',
    url: '/shop',
    type: 'website',
    images: ['/opengraph-image.jpg'], // setting openGraph drops the default card
  },
};

/**
 * Fetch the catalogue and the category list together.
 *
 * `limit: 100` matches what the client page requested before, and is the
 * ceiling on this approach: faceting and counting still happen in the browser
 * over the whole set, because the counts beside each facet have to be computed
 * across all products, not just the current page. The API already accepts
 * category/brand/shape/gender/material/price/sort, so moving faceting to the
 * server is the natural follow-up once the real catalogue lands — tracked in
 * TASKS.md C3.
 */
async function loadCatalogue() {
  const api = publicApi({ revalidate: 60, tags: ['catalogue'] });
  // A catalogue outage keeps the last good page rather than caching an empty
  // grid over it; see `readForStaticPage`.
  return readForStaticPage(
    'shop',
    async () => {
      const [products, categories] = await Promise.all([
        api.catalog.listProducts({ limit: 100 }),
        api.catalog.listCategories({ inUse: true }),
      ]);
      return {
        products: products?.items ?? [],
        categories: [
          { name: 'All', id: null },
          ...(categories ?? []).map((c) => ({ id: c.id, name: c.name, slug: c.slug })),
        ],
      };
    },
    { products: [], categories: [] },
  );
}

export default async function Page() {
  const { products, categories } = await loadCatalogue();

  return (
    <div className="min-h-screen bg-white">
      {/* Hero Banner Section — static, so it stays on the server. */}
      <section className="relative flex w-full flex-col items-center overflow-hidden px-6 py-12 sm:px-10 sm:py-16 xl:h-[314px] xl:px-[139.6px] xl:py-0 xl:pt-[80px]">
        <Image
          src="/images/shop-banner-cropped.webp"
          alt=""
          fill
          priority
          sizes="100vw"
          className="z-0 object-cover object-center"
        />
        {/* Overlay (#F9F9F9 at 50% opacity) */}
        <div className="absolute inset-0 z-0 bg-[#F9F9F980]" />

        <div className="relative z-10 flex w-full min-w-0 flex-col items-center xl:h-[154px] xl:w-[1160.8px]">
          <h1
            className="flex items-center justify-center text-center text-[#000000] xl:mt-[2.4px] xl:h-[84px] xl:w-[410px] xl:whitespace-nowrap"
            style={{
              fontFamily: 'var(--font-poppins), sans-serif',
              fontWeight: 700,
              fontSize: 'clamp(32px, 8vw, 56px)',
              lineHeight: 1.3,
            }}
          >
            Our Collection
          </h1>
          <p
            className="mt-3 flex items-center justify-center text-center text-[#000000] xl:mt-[14px] xl:h-[54px] xl:w-[700px]"
            style={{
              fontFamily: 'var(--font-montserrat), sans-serif',
              fontWeight: 400,
              fontSize: 'clamp(14px, 3.2vw, 18px)',
              lineHeight: 1.5,
            }}
          >
            Browse through our extensive range of premium eyewear, from classic frames to modern
            sunglasses.
          </p>
        </div>
      </section>

      <ShopBrowser products={products} categories={categories} />
    </div>
  );
}
