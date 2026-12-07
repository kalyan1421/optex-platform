'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { normalizeKenyanPhone, KENYAN_PHONE_HINT } from '@/lib/phone';

/** Edit the account's own name and phone (`PATCH /me`). */
export default function ProfileDetailsForm({ userId }) {
  const [loaded, setLoaded] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    api.account
      .me()
      .then((me) => {
        if (cancelled) return;
        setFullName(me.full_name ?? '');
        const n = normalizeKenyanPhone(me.phone);
        setPhone(n ? `0${n.slice(3)}` : (me.phone ?? ''));
      })
      .catch((err) => console.error('[profile] me fetch failed:', err))
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  async function handleSubmit(e) {
    e.preventDefault();
    setMessage('');
    setError('');
    const name = fullName.trim();
    if (name.length < 2) {
      setError('Please enter your full name.');
      return;
    }
    let normalized;
    if (phone.trim()) {
      normalized = normalizeKenyanPhone(phone);
      if (!normalized) {
        setError(KENYAN_PHONE_HINT);
        return;
      }
    }
    setSaving(true);
    try {
      await api.account.updateMe({ full_name: name, ...(normalized ? { phone: normalized } : {}) });
      setMessage('Your details have been saved.');
    } catch (err) {
      setError(err?.message || 'Could not save your details.');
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
      <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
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
          {saving ? 'Saving…' : 'Save'}
        </button>
      </form>
      {message ? (
        <p role="status" className="mt-3 text-sm text-green-700">
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      ) : null}
    </section>
  );
}
