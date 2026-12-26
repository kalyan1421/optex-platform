'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { customerErrorMessage } from '@/lib/errors';

const NOTHING = { key: null, data: undefined, error: '' };

/**
 * Something a page reads when it opens, with "loading", "failed" and "here it
 * is" kept apart. A page that only kept the list could not tell a failed read
 * from an empty one, and told customers "none yet" when the server was down.
 *
 * What was read stays on screen when reading it again fails, and an answer that
 * arrives after `key` changed is dropped.
 *
 * @template T
 * @param {string | null} key What is being read (a customer, a tab); null waits.
 * @param {() => Promise<T>} read
 * @param {string} what What is read, as in "Could not load [what]".
 * @returns {{ data: T | undefined, loading: boolean, error: string, busy: boolean,
 *   reload: () => Promise<void>, setData: (change: (data: T) => T) => void }}
 *   `loading` while there is nothing to show yet, `busy` during any read.
 */
export function useLoad(key, read, what) {
  const [answer, setAnswer] = useState(NOTHING);
  const [busy, setBusy] = useState(false);
  const latest = useRef(read);
  latest.current = read;
  const round = useRef(0);

  const reload = useCallback(async () => {
    if (key === null) return;
    const mine = ++round.current;
    setBusy(true);
    try {
      const data = await latest.current();
      if (mine === round.current) setAnswer({ key, data, error: '' });
    } catch (err) {
      console.error(`Could not load ${what}:`, err);
      if (mine !== round.current) return;
      const error = customerErrorMessage(err, 'Please try again in a moment.');
      setAnswer((last) => ({ key, data: last.key === key ? last.data : undefined, error }));
    } finally {
      if (mine === round.current) setBusy(false);
    }
  }, [key, what]);

  useEffect(() => {
    void reload();
    return () => {
      round.current += 1;
    };
  }, [reload]);

  const setData = useCallback((change) => {
    setAnswer((last) => (last.data === undefined ? last : { ...last, data: change(last.data) }));
  }, []);

  const { data, error } = answer.key === key ? answer : NOTHING;
  return { data, loading: data === undefined && !error, error, busy, reload, setData };
}
