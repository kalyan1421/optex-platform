'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

/**
 * Contract C4: Pesapal sends the customer back here with
 * `?OrderTrackingId=…&OrderMerchantReference=<order_number>`. Ask the API for
 * the transaction's status — which also records it if the IPN has not landed
 * yet — then hand over to the order page, which shows paid / pending / failed
 * from the order itself. The mobile app's webview treats any URL containing
 * `/payment/pesapal/return` as its finish signal.
 */
function PesapalReturn() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const trackingId = params.get('OrderTrackingId');
  const merchantRef = params.get('OrderMerchantReference');
  // 'checking' | 'unmatched' (the API answered: not one of yours) |
  // 'unreachable' (nobody could tell)
  const [outcome, setOutcome] = useState('checking');
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (authLoading || !userId) return undefined;
    let cancelled = false;
    let answered = true;

    async function findOrderIdByNumber() {
      if (!merchantRef) return null;
      try {
        const page = await api.orders.list({ page: 1, pageSize: 50 });
        return page.data.find((o) => o.orderNumber === merchantRef)?.id ?? null;
      } catch {
        answered = false;
        return null;
      }
    }

    async function check() {
      let orderId = null;
      let declined = false;
      if (trackingId) {
        answered = false;
        // The status call can briefly lag the redirect; retry a few times.
        for (let attempt = 0; attempt < 3 && !orderId && !cancelled; attempt++) {
          try {
            const status = await api.payments.pesapalStatus({ orderTrackingId: trackingId });
            orderId = status.orderId;
            declined = !status.paid && status.status === 'failed';
            answered = true;
          } catch (err) {
            if (err?.status === 404 || err?.status === 403) {
              answered = true;
              break;
            }
            await new Promise((r) => setTimeout(r, 1500));
          }
        }
      }
      if (!orderId) orderId = await findOrderIdByNumber();
      if (cancelled) return;
      if (orderId) {
        // The order itself still says "waiting for payment" after a declined one.
        router.replace(`/order-confirmation/${orderId}${declined ? '?payment=failed' : ''}`);
      } else {
        setOutcome(answered ? 'unmatched' : 'unreachable');
      }
    }

    void check();
    return () => {
      cancelled = true;
    };
  }, [authLoading, userId, trackingId, merchantRef, router, run]);

  const failed = outcome !== 'checking';

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f4f6f8] px-4 pt-24">
      <div className="w-full max-w-md rounded-[24px] border border-gray-100 bg-white p-10 text-center shadow-sm">
        {!failed ? (
          <svg
            className="text-brand-blue mx-auto mb-4 h-10 w-10 animate-spin"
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
        ) : null}
        <h1 className="text-brand-blue mb-2 text-[22px] font-black">
          {outcome === 'checking'
            ? 'Returning from Pesapal'
            : outcome === 'unmatched'
              ? 'Payment not matched'
              : 'We could not check your payment yet'}
        </h1>
        <p className="text-[14px] text-gray-500" role="status">
          {outcome === 'checking'
            ? 'Confirming your payment with Pesapal…'
            : outcome === 'unmatched'
              ? 'We could not match this payment to one of your orders. If money left your account, contact us with the Pesapal reference below.'
              : 'If you already paid, please do not pay again. Check again in a moment, or look at your orders.'}
        </p>
        {failed && trackingId ? (
          <p className="mt-3 text-[12px] text-gray-400">Pesapal reference: {trackingId}</p>
        ) : null}
        {outcome === 'unreachable' ? (
          <button
            type="button"
            onClick={() => {
              setOutcome('checking');
              setRun((n) => n + 1);
            }}
            className="bg-brand-blue mr-3 mt-6 inline-block rounded-full px-8 py-3 text-[14px] font-bold text-white"
          >
            Try again
          </button>
        ) : null}
        {failed ? (
          <Link
            href="/orders"
            className={`mt-6 inline-block rounded-full px-8 py-3 text-[14px] font-bold ${
              outcome === 'unreachable'
                ? 'border-brand-blue text-brand-blue border'
                : 'bg-brand-blue text-white'
            }`}
          >
            View my orders
          </Link>
        ) : null}
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <PesapalReturn />
    </Suspense>
  );
}
