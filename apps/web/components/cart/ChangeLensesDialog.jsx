'use client';

import { useEffect, useRef, useState } from 'react';
import LensConfigurator from '@/components/product/LensConfigurator';
import { useCart } from '@/context/CartContext';
import { customerErrorMessage } from '@/lib/errors';
import { kes } from '@/lib/money';

const FONT = { fontFamily: 'var(--font-montserrat), sans-serif' };

/**
 * "Change lenses" on a cart line: reopens the PDP lens configurator, seeded
 * with the line's current choice, and saves through `changeLenses` — for a
 * signed-in customer that is `PATCH /cart/items/:id/lens`, priced by the
 * server. A refused choice (e.g. an option retired meanwhile) keeps the
 * dialog open with the reason.
 */
export default function ChangeLensesDialog({ item, onClose }) {
  const { changeLenses } = useCart();
  const [choice, setChoice] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dialogRef = useRef(null);

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function save() {
    setSaving(true);
    setError('');
    try {
      await changeLenses(item.id, choice);
      onClose();
    } catch (err) {
      setError(customerErrorMessage(err, 'Could not change the lenses. Please try again.'));
    } finally {
      setSaving(false);
    }
  }

  // `null` means the options did not load — never save that as "no lenses".
  const canSave = !saving && Boolean(choice?.valid);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-lenses-title"
        tabIndex={-1}
        className="max-h-[90vh] w-full max-w-[640px] overflow-y-auto rounded-t-[24px] bg-white p-[24px] shadow-xl outline-none sm:rounded-[24px]"
        style={FONT}
      >
        <div className="mb-[12px] flex items-start justify-between gap-4">
          <div>
            <h2 id="change-lenses-title" className="text-[20px] font-bold text-[#1A1A2E]">
              Change lenses
            </h2>
            <p className="text-[13px] text-[#464652]">{item.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-[24px] leading-none text-[#464652] hover:text-[#1A1A2E]"
          >
            &times;
          </button>
        </div>

        <LensConfigurator initial={item.lens} onChange={setChoice} />

        {error && (
          <p role="alert" className="mb-[12px] text-[13px] font-medium text-[#E53935]">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between gap-4 border-t border-[#F1F5F9] pt-[16px]">
          <span className="text-[14px] text-[#464652]">
            {choice
              ? `Lenses ${choice.lensPriceKes > 0 ? kes(choice.lensPriceKes) : 'included'} per pair`
              : ''}
          </span>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="text-brand-blue rounded-full border border-[#C7C5D4] px-5 py-2.5 text-[14px]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={save}
              disabled={!canSave}
              className="bg-brand-blue rounded-full px-5 py-2.5 text-[14px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save lenses'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
