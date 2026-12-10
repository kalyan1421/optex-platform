'use client';

import { NEAR_ME_MESSAGES } from '@/components/branches/useNearMe';

/**
 * Search by name or town, plus "Near me", for the branch locator and the
 * booking page's branch step (phone audit R10: booking listed 28 branches
 * with no way to narrow them).
 */
export default function BranchSearchBar({ query, onQuery, nearMe, count, className = '' }) {
  const sorted = nearMe.status === 'ready';
  const message =
    NEAR_ME_MESSAGES[nearMe.status] ??
    `${count} branch${count === 1 ? '' : 'es'}${sorted ? ', nearest first' : ''}`;

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <div className="flex gap-2">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Search branches by name or town</span>
          <input
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Town or branch"
            className="focus:border-brand-blue h-12 w-full rounded-full border border-[#C7C5D4] bg-white px-5 text-[16px] text-[#1A1A2E] outline-none placeholder:text-[#6B7280]"
          />
        </label>
        <button
          type="button"
          onClick={sorted ? nearMe.clear : nearMe.locate}
          aria-pressed={sorted}
          disabled={nearMe.status === 'locating'}
          className={`flex h-12 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[14px] font-semibold transition-colors disabled:opacity-60 ${
            sorted
              ? 'border-brand-blue bg-brand-blue text-white'
              : 'text-brand-blue hover:border-brand-blue border-[#C7C5D4] bg-white'
          }`}
        >
          <svg
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="3" />
            <path strokeLinecap="round" d="M12 2v3m0 14v3M2 12h3m14 0h3" />
            <circle cx="12" cy="12" r="7" />
          </svg>
          Near me
        </button>
      </div>
      <p role="status" className="px-1 text-[13px] text-gray-600">
        {message}
      </p>
    </div>
  );
}
