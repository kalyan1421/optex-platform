'use client';

/**
 * A part of the page that could not be loaded: what is missing, and a button
 * that reads it again. Never show an empty state ("No orders yet") instead.
 */
export default function LoadFailed({ title, children, onRetry, busy = false, className = '' }) {
  return (
    <div className={`flex flex-col items-center px-6 py-10 text-center ${className}`}>
      <div role="alert">
        <p className="text-[15px] font-semibold text-[#1a1a1a]">{title}</p>
        {children ? (
          <p className="text-ink-muted mt-1 max-w-[420px] text-[14px] leading-relaxed">
            {children}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => void onRetry()}
        disabled={busy}
        className="bg-brand-blue hover:bg-brand-blue-deep mt-5 inline-flex h-11 items-center justify-center rounded-full px-6 text-[14px] font-bold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busy ? 'Trying again…' : 'Try again'}
      </button>
    </div>
  );
}
