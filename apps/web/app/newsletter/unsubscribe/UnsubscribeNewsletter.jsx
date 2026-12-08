'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

const MESSAGES = {
  working: 'Unsubscribing you…',
  done: 'You have been unsubscribed. You will not receive our newsletter any more.',
  invalid: 'This unsubscribe link is not valid. If you keep receiving emails, contact us.',
  error: 'We could not unsubscribe you just now. Please try the link again in a moment.',
};

/**
 * Calls the unsubscribe endpoint once on mount. Every state renders the same
 * single paragraph in a fixed-height box, so the swap from "working" to the
 * result does not shift the page.
 */
export default function UnsubscribeNewsletter({ token }) {
  const [state, setState] = useState(token ? 'working' : 'invalid');

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api.engagement
      .unsubscribe(token)
      .then(() => !cancelled && setState('done'))
      .catch((err) => {
        if (cancelled) return;
        setState(err?.status === 404 || err?.status === 400 ? 'invalid' : 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="flex min-h-[96px] flex-col items-center justify-center gap-4">
      <p
        role="status"
        aria-live="polite"
        className={`text-[15px] leading-relaxed ${state === 'done' ? 'text-green-700' : state === 'working' ? 'text-gray-500' : 'text-[#E53935]'}`}
      >
        {MESSAGES[state]}
      </p>
      <Link href="/" className="text-brand-blue text-[14px] font-semibold underline">
        Back to the shop
      </Link>
    </div>
  );
}
