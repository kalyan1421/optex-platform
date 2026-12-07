'use client';

import { usePaymentsConfig } from '@/lib/payments';

/**
 * Contract C2: a slim notice on checkout and the order page whenever payments
 * are not live, so nobody mistakes a test order for a real charge.
 */
export default function TestModeBanner({ className = '' }) {
  const { mode, loaded } = usePaymentsConfig();
  if (!loaded || mode === 'live') return null;
  return (
    <div
      role="note"
      data-testid="test-mode-banner"
      className={`w-full rounded-[14px] border border-amber-300 bg-amber-50 px-4 py-2.5 text-center text-[13px] font-semibold text-amber-900 ${className}`}
    >
      Test payments — no real money is charged
      {mode === 'mock' ? ' (simulated payments)' : ' (provider sandbox)'}.
    </div>
  );
}
