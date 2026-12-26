import { Skeleton } from '@/components/ui/Skeleton';

/** Stands in for /cart and /checkout until the cart has been read. */
export default function CartSkeleton({ title, label = 'Loading your cart' }) {
  return (
    <div className="min-h-screen bg-white" role="status" aria-busy="true" aria-label={label}>
      <div className="mx-auto w-full max-w-[1440px] px-6 pb-[100px] pt-[20px] lg:px-[100px]">
        <h1
          className="text-brand-blue m-0 mb-[27px] text-[36px] font-bold leading-[46.8px]"
          style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
        >
          {title}
        </h1>
        <div className="flex flex-col items-start gap-9 lg:flex-row lg:gap-[54px]">
          <div className="flex w-full flex-col gap-[27px] lg:w-[736px]">
            <Skeleton className="h-[216px] w-full rounded-[36px]" />
            <Skeleton className="h-[216px] w-full rounded-[36px]" />
          </div>
          <Skeleton className="h-[420px] w-full rounded-[36px] lg:w-[450px]" />
        </div>
        <span className="sr-only">{label}…</span>
      </div>
    </div>
  );
}
