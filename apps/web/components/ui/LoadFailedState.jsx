import Link from 'next/link';

/**
 * "We could not load this", with a button that loads it again. Not an empty
 * state: it never says that there is nothing here.
 */
export default function LoadFailedState({ title, heading, description, onRetry, busy = false }) {
  return (
    <div className="min-h-screen bg-white">
      <div className="mx-auto w-full max-w-[1440px] px-6 pb-[100px] pt-[20px] lg:px-[100px]">
        <h1
          className="text-brand-blue m-0 mb-[27px] text-[36px] font-bold leading-[46.8px]"
          style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
        >
          {title}
        </h1>
        <div
          role="alert"
          className="mx-auto flex max-w-[736px] flex-col items-center rounded-[36px] border-[1.13px] border-[rgba(199,197,212,0.3)] bg-white px-6 py-[72px] text-center"
        >
          <h2
            className="text-brand-blue m-0 mb-[9px] text-[27px] font-bold"
            style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
          >
            {heading}
          </h2>
          <p className="m-0 mb-[32px] max-w-[420px] text-[18px] leading-[27px] text-[#464652]">
            {description}
          </p>
          <div className="flex flex-col items-center gap-[16px] sm:flex-row">
            <button
              type="button"
              onClick={onRetry}
              disabled={busy}
              className="hover:bg-brand-blue-deep bg-brand-blue flex h-[54px] items-center justify-center rounded-full px-[36px] text-[16px] font-bold text-white transition-colors disabled:opacity-60"
            >
              {busy ? 'Trying…' : 'Try again'}
            </button>
            <Link
              href="/contact"
              className="text-brand-blue flex h-[54px] items-center justify-center rounded-full border-[1.13px] border-[#C7C5D4] px-[36px] text-[16px] font-bold transition-colors hover:bg-[#F3F3F6]"
            >
              Contact us
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
