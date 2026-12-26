'use client';

import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { customerErrorMessage } from '@/lib/errors';

const CONFIRM_WORD = 'DELETE';

/**
 * "Delete account" (contract C1). Typed confirmation, then
 * `POST /api/me/delete`; an account with open orders gets a 409 OPEN_ORDERS
 * and an explanation instead. On success the session is signed out and the
 * customer lands on the public account-deletion page.
 */
export default function DeleteAccount() {
  const { signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleDelete(e) {
    e.preventDefault();
    if (typed.trim().toUpperCase() !== CONFIRM_WORD) {
      setError(`Type ${CONFIRM_WORD} to confirm.`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.account.deleteMe();
      try {
        // The auth user is gone server-side; clear the local session too.
        await signOut();
      } catch {
        // Already invalid — nothing more to clear.
      }
      // A full navigation, so the protected page's "signed out → /login"
      // effect cannot win the race.
      window.location.replace('/account-deletion?deleted=1');
    } catch (err) {
      if (err?.code === 'OPEN_ORDERS') {
        setError(
          'You have orders that are still awaiting payment, being prepared or on their way. Your account can be deleted once they are delivered or cancelled.',
        );
      } else {
        setError(
          customerErrorMessage(
            err,
            'Could not delete your account. Please try again or contact us.',
          ),
        );
      }
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="delete-account-heading"
      className="mt-6 rounded-[24px] border border-red-100 bg-white p-6 shadow-sm sm:p-8"
    >
      <h2 id="delete-account-heading" className="text-[18px] font-bold text-[#1a1a1a]">
        Delete account
      </h2>
      <p className="mt-1 text-[13px] leading-relaxed text-gray-500">
        Permanently deletes your login, profile, saved addresses, cart, wishlist, prescriptions and
        eye-care records. Orders and payment records are kept for tax purposes without your personal
        details.{' '}
        <Link href="/account-deletion" className="text-brand-blue font-semibold underline">
          What is deleted and kept
        </Link>
      </p>

      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-4 rounded-xl border border-red-300 px-5 py-2.5 text-sm font-bold text-red-600 transition-colors hover:bg-red-50"
        >
          Delete my account
        </button>
      ) : (
        <form onSubmit={handleDelete} className="mt-4 space-y-3">
          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600"
            >
              {error}
            </div>
          ) : null}
          <label htmlFor="delete-confirm" className="block text-sm font-semibold text-gray-700">
            This cannot be undone. Type <strong>{CONFIRM_WORD}</strong> to confirm.
          </label>
          <input
            id="delete-confirm"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm focus:border-red-400 focus:bg-white focus:outline-none"
          />
          <div className="flex gap-3">
            <button
              type="submit"
              disabled={busy || typed.trim().toUpperCase() !== CONFIRM_WORD}
              className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? 'Deleting…' : 'Permanently delete account'}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setTyped('');
                setError('');
              }}
              className="rounded-xl border border-gray-200 px-5 py-2.5 text-sm font-semibold text-gray-600 hover:bg-gray-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
