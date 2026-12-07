'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { kes } from '@/lib/money';
import { normalizeKenyanPhone, KENYAN_PHONE_HINT } from '@/lib/phone';
import {
  formatCountdown,
  isPayable,
  paymentErrorMessage,
  testPaymentUrl,
  useNow,
  usePaymentsConfig,
} from '@/lib/payments';

/** How long the "check your phone" state waits for M-Pesa before giving up. */
export const MPESA_WAIT_MS = 90_000;
const POLL_MS = 3_000;

const METHOD_LABELS = {
  mpesa: 'M-Pesa',
  pesapal: 'Card / other (Pesapal)',
};

/**
 * Pay — or pay again — for an order that is still awaiting payment.
 *
 * Used by checkout right after the order is created and by the order page for
 * a pending or failed payment. Owns the M-Pesa "check your phone" wait with a
 * countdown, a timeout message, resending the STK prompt to an editable
 * number, and handing over to Pesapal. Every API refusal is shown here, in
 * place, rather than navigating away from it.
 *
 * @param {object} props
 * @param {import('@optex/api-client').OrderDetail} props.order
 * @param {string|null} [props.initialReference] a CheckoutRequestID already pushed
 * @param {string} [props.initialError]
 * @param {(detail: import('@optex/api-client').OrderDetail) => void} [props.onPaid]
 * @param {(detail: import('@optex/api-client').OrderDetail) => void} [props.onOrderChange]
 */
export default function OrderPaymentPanel({
  order,
  initialReference = null,
  initialError = '',
  onPaid,
  onOrderChange,
}) {
  const config = usePaymentsConfig();
  const onlineMethods = config.methods.filter((m) => m === 'mpesa' || m === 'pesapal');
  const [method, setMethod] = useState(order.paymentMethod === 'pesapal' ? 'pesapal' : 'mpesa');
  const [phone, setPhone] = useState(() => {
    const raw = order?.shipping?.phone ?? '';
    const n = normalizeKenyanPhone(raw);
    return n ? `0${n.slice(3)}` : raw;
  });
  const [phase, setPhase] = useState(
    initialReference ? 'waiting' : initialError ? 'failed' : 'idle',
  );
  const [reference, setReference] = useState(initialReference);
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);
  const [waitStartedAt, setWaitStartedAt] = useState(() => (initialReference ? Date.now() : 0));

  const now = useNow(true);
  const expiresAt = order.expiresAt ? Date.parse(order.expiresAt) : null;
  const payable = isPayable(order, now);

  // Keep the chosen method valid once the config arrives.
  useEffect(() => {
    if (onlineMethods.length && !onlineMethods.includes(method)) setMethod(onlineMethods[0]);
  }, [onlineMethods, method]);

  const refreshOrder = useCallback(async () => {
    try {
      const detail = await api.orders.get(order.id);
      onOrderChange?.(detail);
      return detail;
    } catch {
      return null;
    }
  }, [order.id, onOrderChange]);

  // ── M-Pesa wait: poll the STK status until paid, failed or timed out ──────
  const pollingRef = useRef(false);
  useEffect(() => {
    if (phase !== 'waiting' || !reference) return undefined;
    let cancelled = false;
    pollingRef.current = true;

    async function tick() {
      if (cancelled) return;
      if (Date.now() - waitStartedAt >= MPESA_WAIT_MS) {
        const detail = await refreshOrder();
        if (cancelled) return;
        if (detail?.paymentStatus === 'paid') {
          setPhase('paid');
          onPaid?.(detail);
        } else {
          setPhase('timeout');
        }
        return;
      }
      try {
        const status = await api.payments.mpesaQuery({ checkoutRequestId: reference });
        if (cancelled) return;
        if (status.paid) {
          const detail = await refreshOrder();
          if (cancelled) return;
          setPhase('paid');
          if (detail) onPaid?.(detail);
          return;
        }
        if (status.status === 'failed') {
          setError(
            status.resultDesc
              ? `M-Pesa payment was not completed: ${status.resultDesc}.`
              : 'M-Pesa payment was cancelled or failed.',
          );
          setPhase('failed');
          void refreshOrder();
          return;
        }
      } catch {
        // Transient (network, API waking up) — keep waiting until the timeout.
      }
      if (!cancelled) timer = setTimeout(tick, POLL_MS);
    }

    let timer = setTimeout(tick, POLL_MS);
    return () => {
      cancelled = true;
      pollingRef.current = false;
      clearTimeout(timer);
    };
  }, [phase, reference, waitStartedAt, refreshOrder, onPaid]);

  async function sendMpesa() {
    const normalized = normalizeKenyanPhone(phone);
    if (!normalized) {
      setError(KENYAN_PHONE_HINT);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const push = await api.payments.mpesaStkPush({ orderId: order.id, phone: normalized });
      setReference(push.checkoutRequestId);
      setWaitStartedAt(Date.now());
      setPhase('waiting');
    } catch (err) {
      setError(paymentErrorMessage(err, 'Could not send the M-Pesa prompt. Please try again.'));
      setPhase('failed');
      if (err?.code === 'ORDER_NOT_PAYABLE') void refreshOrder();
    } finally {
      setBusy(false);
    }
  }

  async function payWithPesapal() {
    setBusy(true);
    setError('');
    try {
      const init = await api.payments.pesapalInitiate({ orderId: order.id });
      if (init.redirectUrl) {
        window.location.href = init.redirectUrl;
        return;
      }
      setError('Pesapal did not return a payment page. Please try again or use M-Pesa.');
    } catch (err) {
      setError(paymentErrorMessage(err, 'Could not start the Pesapal payment. Please try again.'));
      if (err?.code === 'ORDER_NOT_PAYABLE') void refreshOrder();
    } finally {
      setBusy(false);
    }
  }

  if (!payable && phase !== 'waiting') {
    return error ? (
      <p
        role="alert"
        className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-[13px] text-red-700"
      >
        {error}
      </p>
    ) : null;
  }

  const amount = kes(order.totalKes, { precise: true });
  const remainingWait = Math.max(0, MPESA_WAIT_MS - (now - waitStartedAt));

  return (
    <div className="space-y-4" data-testid="order-payment-panel">
      {expiresAt && payable ? (
        <p className="text-[13px] text-gray-500" data-testid="payment-expiry">
          Complete payment within{' '}
          <span className="font-bold text-gray-800">{formatCountdown(expiresAt - now)}</span> —
          unpaid orders are cancelled automatically.
        </p>
      ) : null}

      {phase === 'waiting' ? (
        <div
          className="flex items-start gap-3 rounded-2xl border border-yellow-200 bg-yellow-50 px-5 py-4"
          role="status"
          aria-live="polite"
          data-testid="mpesa-waiting"
        >
          <svg
            className="mt-0.5 h-5 w-5 flex-shrink-0 animate-spin text-yellow-600"
            fill="none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
            />
          </svg>
          <div className="flex-1 text-[13px] leading-relaxed text-yellow-800">
            <p className="mb-0.5 text-[14px] font-bold">Check your phone</p>
            <p>
              We sent an M-Pesa prompt for <strong>{amount}</strong>. Enter your M-Pesa PIN on your
              phone to pay. Waiting for confirmation…{' '}
              <span className="font-bold tabular-nums">{formatCountdown(remainingWait)}</span>
            </p>
            {config.mode === 'mock' && reference ? (
              <Link
                href={testPaymentUrl({ orderId: order.id, method: 'mpesa', reference })}
                className="mt-2 inline-block font-bold text-yellow-900 underline"
              >
                Open test payment screen
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}

      {phase === 'timeout' ? (
        <div
          role="alert"
          className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-[13px] text-amber-800"
          data-testid="mpesa-timeout"
        >
          <p className="mb-0.5 text-[14px] font-bold">We haven&apos;t received confirmation yet</p>
          <p>
            If you entered your PIN, the payment may still come through — this page updates when it
            does. If you didn&apos;t get the prompt or it expired, check the number below and send
            it again.
          </p>
        </div>
      ) : null}

      {error && phase !== 'waiting' ? (
        <p
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-[13px] text-red-700"
          data-testid="payment-error"
        >
          {error}
        </p>
      ) : null}

      {phase !== 'waiting' && phase !== 'paid' ? (
        <div className="space-y-3 rounded-2xl border border-gray-100 bg-[#f8fafc] p-5">
          {onlineMethods.length > 1 ? (
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Payment method">
              {onlineMethods.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={method === m}
                  onClick={() => setMethod(m)}
                  className={`rounded-full border px-4 py-2 text-[13px] font-bold ${method === m ? 'border-brand-blue bg-brand-blue text-white' : 'border-gray-300 bg-white text-gray-700'}`}
                >
                  {METHOD_LABELS[m]}
                </button>
              ))}
            </div>
          ) : null}

          {method === 'mpesa' ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <label className="flex flex-1 flex-col gap-1 text-[13px] font-semibold text-gray-700">
                M-Pesa phone number
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0712 345 678"
                  className="focus:border-brand-blue h-11 rounded-full border border-gray-300 bg-white px-4 text-[14px] font-normal outline-none"
                />
              </label>
              <button
                type="button"
                onClick={sendMpesa}
                disabled={busy}
                className="bg-brand-blue h-11 rounded-full px-6 text-[14px] font-bold text-white transition-colors hover:bg-blue-900 disabled:opacity-60"
              >
                {busy ? 'Sending…' : phase === 'idle' ? `Pay ${amount} with M-Pesa` : 'Pay again'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={payWithPesapal}
              disabled={busy}
              className="bg-brand-blue h-11 w-full rounded-full px-6 text-[14px] font-bold text-white transition-colors hover:bg-blue-900 disabled:opacity-60"
            >
              {busy ? 'Opening Pesapal…' : `Continue to Pesapal to pay ${amount}`}
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
