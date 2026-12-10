import {
  FilterSidebarSkeleton,
  ProductGridSkeleton,
  ShopHeroSkeleton,
  Skeleton,
} from '@/components/ui/Skeleton';

/**
 * Streaming fallback for /shop (audit F-10).
 *
 * Mirrors the real route: tinted hero band, then the `max-w-[1240px]` two-column
 * body — the 250px filter rail beside the results column, whose header row
 * carries the result count and sort control above a 3-up card grid.
 */
export default function Loading() {
  return (
    <div className="min-h-screen bg-white">
      <ShopHeroSkeleton />

      <div className="mx-auto mb-12 w-full max-w-[1240px] px-6 xl:mb-[100px] xl:mt-[40px] xl:px-[16px]">
        <div className="flex flex-col xl:flex-row xl:items-start xl:gap-[40px]">
          <FilterSidebarSkeleton />

          <section className="mt-10 flex flex-col xl:mt-0 xl:w-[918px] xl:gap-[24px]">
            <div className="mb-6 flex items-center justify-between xl:mb-0 xl:h-[36px]">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-9 w-44 rounded-full" />
            </div>
            <ProductGridSkeleton count={6} cols={3} />
          </section>
        </div>
      </div>
    </div>
  );
}
