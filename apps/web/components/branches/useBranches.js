'use client';

import { useLoad } from '@/components/support/useLoad';
import { api } from '@/lib/api';

/** One array, so effects that depend on the list do not run on every render. */
const NO_BRANCHES = [];

/**
 * The branch list for a page that reads it in the browser. `loading`, `failed`
 * and an empty `branches` are three different answers.
 *
 * @param {object[] | null} [initial] Branches the server already read, or null
 *   to read them here.
 */
export function useBranches(initial = null) {
  const { data, error, busy, loading, reload } = useLoad(
    initial === null ? 'branches' : null,
    async () => (await api.branches.list()) ?? [],
    'the branches',
  );
  return {
    branches: initial ?? data ?? NO_BRANCHES,
    loading: initial === null && (busy || loading),
    failed: Boolean(error),
    reload,
  };
}
