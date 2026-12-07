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
  const [message, setMessage] = useState('Confirming your payment with Pesapal…');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (authLoading || !userId) return undefined;
    let cancelled = false;

    async function findOrderIdByNumber() {
      if (!merchantRef) return null;
      try {
        const page = await api.orders.list({ page: 1, pageSize: 50 });
        return page.data.find((o) => o.orderNumber === merchantRef)?.id ?? null;
      } catch {
        return null;
      }
    }

    async function run() {
      let orderId = null;
      if (trackingId) {
        // The status call can briefly lag the redirect; retry a few times.
        for (let attempt = 0; attempt < 3 && !orderId && !cancelled; attempt++) {
          try {
            const status = await api.payments.pesapalStatus({ orderTrackingId: trackingId });
            orderId = status.orderId;
          } catch (err) {
            if (err?.status === 404 || err?.status === 403) break;
            await new Promise((r) => setTimeout(r, 1500));
          }
        }
      }
      if (!orderId) orderId = await findOrderIdByNumber();
      if (cancelled) return;
      if (orderId) {
        router.replace(`/order-confirmation/${orderId}`);
      } else {
        setFailed(true);
        setMessage(
          'We could not match this payment to one of your orders. If money left your account, contact us with the Pesapal reference below.',
        );
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [authLoading, userId, trackingId, merchantRef, router]);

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
          {failed ? 'Payment not matched' : 'Returning from Pesapal'}
        </h1>
        <p className="text-[14px] text-gray-500" role="status">
          {message}
        </p>
        {failed && trackingId ? (
          <p className="mt-3 text-[12px] text-gray-400">Pesapal reference: {trackingId}</p>
        ) : null}
        {failed ? (
          <Link
            href="/profile"
            className="bg-brand-blue mt-6 inline-block rounded-full px-8 py-3 text-[14px] font-bold text-white"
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
