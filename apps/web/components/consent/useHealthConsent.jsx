'use client';

import React, { useCallback, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { customerErrorMessage } from '@/lib/errors';

/**
 * Health-data consent gate (R5 clinic follow-ups, migration 0084).
 *
 * `ensureConsent()` resolves `true` when the customer has accepted the
 * CURRENT consent version — asking once, in a dialog, if they have not — and
 * `false` if they close the dialog. A new version on the server asks again.
 *
 * Fails open: if the consent endpoint is unreachable (an API older than
 * 0084, or a network blip) the action proceeds. The server is the real gate
 * when `HEALTH_CONSENT_REQUIRED=true`, answering 403 `CONSENT_REQUIRED`.
 *
 * Usage: `const { ensureConsent, consentDialog } = useHealthConsent();`
 * render `{consentDialog}` and `await ensureConsent()` before the action.
 */
export function useHealthConsent() {
  const [consent, setConsent] = useState(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const acceptedRef = useRef(false);
  const resolverRef = useRef(null);

  const settle = useCallback((value) => {
    setOpen(false);
    const resolve = resolverRef.current;
    resolverRef.current = null;
    if (resolve) resolve(value);
  }, []);

  const ensureConsent = useCallback(async () => {
    if (acceptedRef.current) return true;
    let status;
    try {
      status = await api.consents.healthData();
    } catch (err) {
      console.warn('health-data consent status unavailable:', err);
      return true;
    }
    if (status.accepted) {
      acceptedRef.current = true;
      return true;
    }
    setConsent(status);
    setError('');
    setOpen(true);
    return new Promise((resolve) => {
      resolverRef.current = resolve;
    });
  }, []);

  async function accept() {
    if (!consent) return;
    setSaving(true);
    setError('');
    try {
      const next = await api.consents.acceptHealthData(consent.version);
      if (next.accepted) {
        acceptedRef.current = true;
        settle(true);
      }
    } catch (err) {
      if (err?.code === 'CONSENT_VERSION_OUTDATED') {
        // The wording changed while the dialog was open: show the new text.
        try {
          setConsent(await api.consents.healthData());
          setError('The consent text was updated. Please read it again.');
        } catch (_) {
          setError('Could not load the updated consent text. Please try again.');
        }
      } else {
        setError(customerErrorMessage(err, 'Could not save your consent. Please try again.'));
      }
    } finally {
      setSaving(false);
    }
  }

  const consentDialog =
    open && consent ? (
      <div
        className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="health-consent-title"
      >
        <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[24px] bg-white p-6 shadow-xl sm:p-8">
          <h2
            id="health-consent-title"
            className="text-brand-blue mb-4 font-[Montserrat] text-[20px] font-black"
          >
            {consent.title}
          </h2>
          <div className="space-y-3 text-[14px] leading-relaxed text-gray-700">
            {consent.body.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
          <p className="mt-4 text-[12px] text-gray-400">Version {consent.version}</p>
          {error && <p className="mt-3 text-[13px] text-[#E53935]">{error}</p>}
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => settle(false)}
              disabled={saving}
              className="rounded-full border border-gray-200 px-5 py-3 text-[14px] font-bold text-gray-600 hover:bg-gray-50"
            >
              Not now
            </button>
            <button
              type="button"
              onClick={accept}
              disabled={saving}
              className="bg-brand-blue rounded-full px-5 py-3 text-[14px] font-bold text-white hover:opacity-90 disabled:opacity-60"
            >
              {saving ? 'Saving…' : consent.acceptLabel}
            </button>
          </div>
        </div>
      </div>
    ) : null;

  return { ensureConsent, consentDialog };
}
