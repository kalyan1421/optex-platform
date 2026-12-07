'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useCart } from '@/context/CartContext';
import { customerErrorMessage } from '@/lib/errors';

/**
 * "Buy again" — SPEC-06 R10.
 *
 * Puts the order's still-available lines (with the same lens option) back in
 * the cart through `POST /orders/:id/reorder`. Availability is decided by the
 * API; the cart context shows a success toast for what went in and an error
 * toast naming anything discontinued or out of stock. Goes to the cart only
 * when something was actually added.
 */
export default function BuyAgainButton({ orderId, className = '' }) {
  const { reorder } = useCart();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function onClick() {
    setBusy(true);
    setError('');
    try {
      const result = await reorder(orderId);
      if (result.added > 0) router.push('/cart');
    } catch (e) {
      setError(
        customerErrorMessage(e, 'Could not add these items to your cart. Please try again.'),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={onClick}
        disabled={busy}
        className="bg-brand-blue inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-[12px] font-bold text-white shadow transition-all hover:bg-[#1e2361] disabled:cursor-not-allowed disabled:opacity-60"
      >
        <svg
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
          />
        </svg>
        {busy ? 'Adding to cart…' : 'Buy again'}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-[12px] font-medium text-[#E53935]">
          {error}
        </p>
      )}
    </div>
  );
}
