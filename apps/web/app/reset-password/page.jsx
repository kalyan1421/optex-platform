'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createBrowserSupabase } from '@optex/db/browser';
import { api } from '@/lib/api';
import { openResetLink } from '@/lib/auth-session';
import { customerErrorMessage } from '@/lib/errors';
import { useTypedEarly } from '@/lib/use-typed-early';

/** Why no password can be set, by what `openResetLink` answered. */
const LINK_PROBLEMS = {
  refused: 'This link has expired or was already used.',
  missing: 'Invalid or expired reset link. Please request a new one.',
  unknown: 'We could not check your reset link. Please check your connection and try again.',
};

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  useTypedEarly({ 'reset-password': setPassword, 'reset-confirm-password': setConfirmPw });
  // 'checking', or what `openResetLink` answered.
  const [link, setLink] = useState('checking');

  // F-22 FIX: the recovery session is opened with the Supabase browser client,
  // but setting the new password goes through the API, the proxy pattern every
  // other auth mutation already follows.
  const checkLink = useCallback(async () => {
    setLink('checking');
    const answer = await openResetLink(createBrowserSupabase(), window.location.hash);
    // The address is a key to the account: take it out as soon as it is used.
    // It stays after an outage, so trying again or reloading still works.
    if (answer !== 'unknown' && window.location.hash) {
      const { pathname, search } = window.location;
      window.history.replaceState(window.history.state, '', pathname + search);
    }
    setLink(answer);
  }, []);

  useEffect(() => {
    void checkLink();
  }, [checkLink]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (password !== confirmPw) {
      setError('Passwords do not match.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      // Carries the recovery session's access token automatically — the API
      // client's getAccessToken() reads the same Supabase browser client that
      // `checkLink` put the session in.
      await api.auth.resetPassword({ password });
      setDone(true);
      setTimeout(() => router.push('/login'), 3000);
    } catch (err) {
      setError(customerErrorMessage(err, 'Your password was not changed. Please try again.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f8f9fa] px-4 py-16">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <h1 className="mb-2 text-3xl font-bold text-[#1A1A2E]">Set New Password</h1>
          <p className="text-sm text-gray-500">Choose a strong password for your account.</p>
        </div>

        <div className="rounded-2xl border border-gray-100 bg-white p-8 shadow-sm">
          {done ? (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
                <svg
                  className="h-8 w-8 text-green-600"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <h2 className="text-lg font-semibold text-gray-900">Password updated!</h2>
              <p className="text-sm text-gray-500">Redirecting you to sign in…</p>
              <Link
                href="/login"
                className="text-brand-blue mt-2 inline-block text-sm font-semibold hover:underline"
              >
                Sign In now
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              {(LINK_PROBLEMS[link] || error) && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600"
                >
                  {LINK_PROBLEMS[link] || error}{' '}
                  {link === 'unknown' ? (
                    <button
                      type="button"
                      onClick={() => void checkLink()}
                      className="font-semibold underline"
                    >
                      Try again
                    </button>
                  ) : LINK_PROBLEMS[link] ? (
                    <Link href="/forgot-password" className="font-semibold underline">
                      Request new link
                    </Link>
                  ) : null}
                </div>
              )}

              <div>
                <label
                  htmlFor="reset-password"
                  className="mb-1.5 block text-sm font-semibold text-gray-700"
                >
                  New Password
                </label>
                <input
                  id="reset-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
                  placeholder="At least 8 characters"
                  className="focus:border-brand-blue w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-900 transition-colors placeholder:text-gray-400 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="reset-confirm-password"
                  className="mb-1.5 block text-sm font-semibold text-gray-700"
                >
                  Confirm Password
                </label>
                <input
                  id="reset-confirm-password"
                  type="password"
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                  required
                  placeholder="Repeat your new password"
                  className="focus:border-brand-blue w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-900 transition-colors placeholder:text-gray-400 focus:bg-white focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading || link !== 'ready'}
                className="bg-brand-blue w-full rounded-xl py-3 text-sm font-bold text-white transition-colors hover:bg-[#1a1a5c] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? 'Updating…' : 'Set New Password'}
              </button>

              {link === 'checking' && (
                <p className="text-center text-xs text-gray-500">Verifying reset link…</p>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
