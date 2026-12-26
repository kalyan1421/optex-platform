'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { useTypedEarly } from '@/lib/use-typed-early';

const FONT_BODY = 'var(--font-montserrat), sans-serif';

/**
 * Footer newsletter sign-up (SPEC-12 D) → `POST /api/newsletter`.
 *
 * The API answers the same way whether the address is new or already listed,
 * so this always shows one "subscribed" message on success. The status line
 * has a reserved height, so showing a message never moves the footer.
 */
export default function NewsletterForm() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState('idle'); // idle | sending | done | error
  const [message, setMessage] = useState('');
  const ready = useTypedEarly({ 'newsletter-email': setEmail });

  async function onSubmit(e) {
    e.preventDefault();
    const value = email.trim();
    if (!value) {
      setState('error');
      setMessage('Please enter your email address.');
      return;
    }
    setState('sending');
    setMessage('');
    try {
      await api.engagement.subscribe({ email: value, source: 'web_footer' });
      setState('done');
      setMessage('Thanks — you are subscribed. You can unsubscribe from any email.');
      setEmail('');
    } catch (err) {
      setState('error');
      setMessage(
        err?.status === 429
          ? 'Too many attempts. Please try again later.'
          : err?.status === 400
            ? 'Please enter a valid email address.'
            : 'Could not subscribe right now. Please try again.',
      );
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="flex w-full flex-col gap-2 lg:w-[447.01px]"
      aria-label="Newsletter sign-up"
    >
      <div className="flex w-full flex-col items-stretch gap-3 sm:flex-row">
        <label htmlFor="newsletter-email" className="sr-only">
          Email address
        </label>
        <input
          id="newsletter-email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          maxLength={254}
          placeholder="Your email address"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (state === 'error') setState('idle');
          }}
          aria-invalid={state === 'error' ? 'true' : undefined}
          aria-describedby="newsletter-status"
          className="h-[48px] w-full min-w-0 shrink-0 rounded-[32px] border border-white/20 bg-white/10 px-[20px] text-[16px] text-white outline-none placeholder:text-white/70 focus:border-white/60 sm:h-[46.6px] sm:flex-1 sm:text-[14px]"
          style={{ fontFamily: FONT_BODY }}
        />
        <button
          type="submit"
          disabled={state === 'sending' || !ready}
          className="bg-danger flex h-[48px] items-center justify-center rounded-[32px] px-6 text-white transition-transform hover:scale-105 active:scale-95 disabled:cursor-wait disabled:opacity-70 sm:h-[46.6px] sm:w-[135.01px]"
          style={{
            fontFamily: 'var(--font-poppins), sans-serif',
            fontWeight: 600,
            fontSize: '14px',
          }}
        >
          {state === 'sending' ? 'Sending…' : 'Subscribe'}
        </button>
      </div>
      <p
        id="newsletter-status"
        role="status"
        aria-live="polite"
        className={`min-h-[18px] text-[12px] leading-[18px] ${state === 'error' ? 'text-[#FF8A80]' : 'text-white/70'}`}
        style={{ fontFamily: FONT_BODY, margin: 0 }}
      >
        {message}
      </p>
    </form>
  );
}
