import Link from 'next/link';
import { listCuratedProducts, publicApi, readForStaticPage } from '@/lib/api-server';
import ProductCard from '@/components/product/ProductCard';

/**
 * Trending Now home section — Server Component (SPEC-03 R2, Sprint 6).
 *
 * No client wrapper needed here, unlike the other two home sections: there
 * is no Add to Cart button on this grid, and the card's client parts
 * (wishlist heart) are their own components, so the section renders
 * server-side directly. The "Best seller / Trending / Hot" badges are gone:
 * they were handed out by position in the list, not by sales.
 */
export default async function TrendingNow() {
  const api = publicApi({ revalidate: 60, tags: ['catalogue'] });
  const { items: products } = await readForStaticPage(
    'home:TrendingNow',
    () => listCuratedProducts(api, { trending: true, limit: 4 }),
    { items: [] },
  );

  return (
    <section className="flex w-full flex-col items-center bg-[#FFFFFF] px-6 lg:px-[100px]">
      <div className="flex w-full max-w-[1240px] flex-col lg:gap-[60px]">
        {/* Header Row */}
        <div className="flex flex-col justify-between lg:h-[142px] lg:flex-row lg:items-end">
          <div className="flex flex-col lg:h-[142px] lg:max-w-[600px] lg:gap-[16px]">
            <h2
              className="text-[#000000]"
              style={{
                fontFamily: 'var(--font-poppins), sans-serif',
                fontWeight: 700,
                fontSize: 'clamp(28px, 6vw, 48px)',
                lineHeight: 1.5,
              }}
            >
              Trending Now
            </h2>
            <p
              className="text-[#717182]"
              style={{
                fontFamily: 'var(--font-montserrat), sans-serif',
                fontWeight: 400,
                fontSize: '18px',
                lineHeight: '27px',
              }}
            >
              Our most popular designs this season, curated for those who value both style and
              visual excellence.
            </p>
          </div>
          <div className="mt-4 flex justify-start lg:mt-0 lg:justify-end">
            <Link
              href="/shop"
              className="flex items-center justify-center transition-opacity hover:opacity-80 lg:h-[33px] lg:w-[157.58px]"
              style={{ borderBottom: '2px solid #2E3192' }}
            >
              <span
                className="text-brand-blue"
                style={{
                  fontFamily: 'var(--font-poppins), sans-serif',
                  fontWeight: 600,
                  fontSize: '18px',
                  lineHeight: '27px',
                }}
              >
                View all products
              </span>
            </Link>
          </div>
        </div>

        {/* Product Grid */}
        {products.length > 0 ? (
          <div className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4 lg:gap-8">
            {products.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                sizes="(min-width: 1024px) 262px, (min-width: 640px) 45vw, 46vw"
              />
            ))}
          </div>
        ) : (
          // Products are fetched server-side now, so an empty result here means
          // genuinely no products exist — not "still loading" (there is no
          // loading phase any more). An animate-pulse skeleton would render
          // permanently rather than resolving, which is worse than an honest
          // empty state.
          <div
            className="flex min-h-[240px] flex-col items-center justify-center bg-[#FFFFFF] lg:h-[381.75px]"
            style={{ borderRadius: '32px', border: '1px solid #D4D4D4' }}
          >
            <h3
              className="text-[#000000]"
              style={{
                fontFamily: 'var(--font-poppins), sans-serif',
                fontWeight: 600,
                fontSize: '24px',
              }}
            >
              Check back soon for new styles
            </h3>
          </div>
        )}

        {/* Production Level Divider Line (from Design) */}
        <div className="mt-10 h-[1px] w-full bg-[#EAEAEA] lg:mt-[80px]" />
      </div>
    </section>
  );
}
