import Link from 'next/link';
import { publicApi, readForStaticPage } from '@/lib/api-server';
import FeaturedCollectionTabs from '@/components/home/FeaturedCollectionTabs';

/**
 * Featured Collection home section — Server Component (SPEC-03 R2, Sprint 6).
 *
 * Products and categories now fetch server-side; only the tab-switching and
 * the grid it drives need a browser, split into `FeaturedCollectionTabs`.
 */
export default async function FeaturedCollection() {
  const api = publicApi({ revalidate: 60, tags: ['catalogue'] });
  const [{ items: products }, categories] = await Promise.all([
    readForStaticPage(
      'home:FeaturedCollection',
      () => api.catalog.listProducts({ limit: 100, sort: 'featured' }),
      { items: [] },
    ),
    readForStaticPage(
      'home:FeaturedCollection',
      () => api.catalog.listCategories({ inUse: true }),
      [],
    ),
  ]);

  return (
    <section className="flex w-full flex-col items-center bg-[#FFFFFF] px-6 py-12 sm:px-10 xl:px-[100px] xl:pb-[80px] xl:pt-[80px]">
      <div className="flex w-full flex-col items-center xl:w-[1240px] xl:gap-[40px]">
        {/* Header Section */}
        <div className="flex w-full flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between xl:h-[60px] xl:w-[1240px]">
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
            Featured Collection
          </h2>
          <Link
            href="/shop"
            className="flex items-center gap-[4px] transition-opacity hover:opacity-80 xl:h-[24px] xl:w-[168.46px]"
          >
            <span
              className="text-brand-blue whitespace-nowrap capitalize underline decoration-solid"
              style={{
                fontFamily: 'var(--font-poppins), sans-serif',
                fontWeight: 600,
                fontSize: '16px',
                lineHeight: '24px',
              }}
            >
              View Full Catalog
            </span>
            <div className="text-brand-blue flex h-[20px] w-[20px] items-center justify-center xl:h-[20px] xl:w-[20px]">
              <svg
                className="h-full w-full"
                viewBox="0 0 20 20"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M4.16699 10H15.8337"
                  stroke="currentColor"
                  strokeWidth="1.66667"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M10 4.16675L15.8333 10.0001L10 15.8334"
                  stroke="currentColor"
                  strokeWidth="1.66667"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </Link>
        </div>

        <FeaturedCollectionTabs products={products} categories={categories} />
      </div>
    </section>
  );
}
