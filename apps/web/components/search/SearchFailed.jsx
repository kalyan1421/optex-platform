'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import LoadFailed from '@/components/support/LoadFailed';

/** /search when the search itself failed, which is not the same as no results. */
export default function SearchFailed() {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  return (
    <LoadFailed
      className="py-20"
      title="We could not search just now"
      onRetry={() => startTransition(() => router.refresh())}
      busy={busy}
    >
      This is a problem on our side, not with your search. Please try again in a moment.
    </LoadFailed>
  );
}
