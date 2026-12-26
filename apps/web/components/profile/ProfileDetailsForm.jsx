'use client';

import { useEffect, useState } from 'react';
import LoadFailed from '@/components/support/LoadFailed';
import { api } from '@/lib/api';
import { normalizeKenyanPhone, KENYAN_PHONE_HINT } from '@/lib/phone';
import { customerErrorMessage } from '@/lib/errors';

/**
 * Edit the account's own name and phone (`PATCH /me`).
 *
 * @param {{ me: ReturnType<typeof import('@/components/support/useLoad').useLoad> }} props
 *   The account as the profile page loaded it; its heading shows the same name.
 */
export default function ProfileDetailsForm({ me }) {
  const loaded = me.data !== undefined;
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Fill the form once. Saving updates `me` too, and must not undo typing.
  useEffect(() => {
    if (!loaded) return;
    setFullName(me.data.full_name ?? '');
    const n = normalizeKenyanPhone(me.data.phone);
    setPhone(n ? `0${n.slice(3)}` : (me.data.phone ?? ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  async function handleSubmit(e) {
    e.preventDefault();
    setMessage('');
    setError('');
    const name = fullName.trim();
    if (name.length < 2) {
      setError('Please enter your full name.');
      return;
    }
    // null takes the number off the account.
    let normalized = null;
    if (phone.trim()) {
      normalized = normalizeKenyanPhone(phone);
      if (!normalized) {
        setError(KENYAN_PHONE_HINT);
        return;
      }
    }
    setSaving(true);
    try {
      const saved = await api.account.updateMe({ full_name: name, phone: normalized });
      me.setData((old) => ({ ...old, ...saved }));
      setMessage('Your details have been saved.');
    } catch (err) {
      setError(customerErrorMessage(err, 'Your details were not saved. Please try again.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby="details-heading"
      className="mb-8 rounded-[24px] border border-gray-100 bg-white p-6 shadow-sm sm:rounded-[32px] sm:p-8"
    >
      <h2
        id="details-heading"
        className="mb-4 text-[16px] font-bold uppercase tracking-wide text-[#1a1a1a]"
      >
        Your details
      </h2>
      {me.error && !loaded ? (
        <LoadFailed title="We could not load your details" onRetry={me.reload} busy={me.busy}>
          {me.error}
        </LoadFailed>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        >
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-gray-700">
            Full name
            <input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              autoComplete="name"
              disabled={!loaded}
              className="focus:border-brand-blue rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm font-normal focus:bg-white focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-gray-700">
            Phone (M-Pesa)
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              autoComplete="tel"
              placeholder="0712 345 678"
              disabled={!loaded}
              className="focus:border-brand-blue rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm font-normal focus:bg-white focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={saving || !loaded}
            className="bg-brand-blue rounded-xl px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-[#1a1a5c] disabled:opacity-60"
          >
            {!loaded ? 'Loading…' : saving ? 'Saving…' : 'Save'}
          </button>
        </form>
      )}
      {message ? (
        <p role="status" className="mt-3 text-sm text-green-700">
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-danger mt-3 text-sm">
          {error}
        </p>
      ) : null}
    </section>
  );
}
