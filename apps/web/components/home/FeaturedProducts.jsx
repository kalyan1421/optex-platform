import Link from 'next/link';
import { listCuratedProducts, publicApi, readForStaticPage } from '@/lib/api-server';
import FeaturedProductsGrid from '@/components/home/FeaturedProductsGrid';

/**
 * Featured Products home section — Server Component (SPEC-03 R2, Sprint 6).
 *
 * Products now fetch server-side; only the wishlist toggle and Add to Cart
 * grid need a browser, split into `FeaturedProductsGrid`.
 */
export default async function FeaturedProducts() {
  const api = publicApi({ revalidate: 60, tags: ['catalogue'] });
  const { items: products } = await readForStaticPage(
    'home:FeaturedProducts',
    () => listCuratedProducts(api, { featured: true, limit: 8 }),
    { items: [] },
  );

  return (
    <section className="flex w-full flex-col items-center bg-[#FFFFFF] px-6 xl:px-[100px] xl:pb-[80px] xl:pt-[80px]">
      <div className="flex flex-col xl:w-[1240px] xl:gap-[51px]">
        {/* Header Row */}
        <div className="flex flex-col justify-between xl:h-[92px] xl:w-[1240px] xl:flex-row xl:items-end">
          <div className="flex flex-col xl:h-[92px] xl:w-[426.5px] xl:gap-[8px]">
            <h2
              className="capitalize text-[#000000]"
              style={{
                fontFamily: 'var(--font-poppins), sans-serif',
                fontWeight: 600,
                fontSize: 'clamp(26px, 5vw, 40px)',
                lineHeight: 1.5,
                letterSpacing: '-0.4px',
              }}
            >
              Featured Products
            </h2>
            <p
              className="text-[#717182] xl:whitespace-nowrap"
              style={{
                fontFamily: 'var(--font-montserrat), sans-serif',
                fontWeight: 400,
                fontSize: '16px',
                lineHeight: '24px',
              }}
            >
              Discover our handpicked collection of premium eyewear.
            </p>
          </div>
          <div className="mt-4 flex justify-start xl:mt-0 xl:justify-end xl:pb-[4px]">
            <Link
              href="/shop"
              className="flex items-center transition-opacity hover:opacity-80 xl:h-[24px] xl:w-[96.95px]"
            >
              <span
                className="text-brand-blue text-center capitalize underline"
                style={{
                  fontFamily: 'var(--font-poppins), sans-serif',
                  fontWeight: 600,
                  fontSize: '16px',
                  lineHeight: '24px',
                  letterSpacing: '-0.16px',
                }}
              >
                See More
              </span>
              <div className="text-brand-blue flex items-center justify-center xl:h-[24px] xl:w-[24px]">
                <svg
                  width="6"
                  height="12"
                  viewBox="0 0 6 12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="ml-1"
                >
                  <polyline points="1 11 5 6 1 1"></polyline>
                </svg>
              </div>
            </Link>
          </div>
        </div>

        <FeaturedProductsGrid products={products} />
      </div>
    </section>
  );
}
