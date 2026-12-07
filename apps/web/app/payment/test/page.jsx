'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { kes } from '@/lib/money';
import { useAuth } from '@/context/AuthContext';
import { usePaymentsConfig, paymentErrorMessage } from '@/lib/payments';

/**
 * Contract C9: the simulated payment screen used when the API runs with
 * PAYMENTS_MODE=mock. No provider is contacted and no money moves; the buttons
 * complete or fail the mock transaction through the API's normal credit path.
 * Outside mock mode this page refuses to do anything.
 */
function TestPayment() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const config = usePaymentsConfig();
  const orderId = params.get('orderId');
  const method = params.get('method') === 'pesapal' ? 'pesapal' : 'mpesa';
  const reference = params.get('ref');

  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (authLoading || !userId || !orderId) return;
    api.orders
      .get(orderId)
      .then(setOrder)
      .catch((err) => setError(paymentErrorMessage(err, 'Could not load this order.')));
  }, [authLoading, userId, orderId]);

  function finish(orderNumber, failed = false) {
    if (method === 'pesapal') {
      const sp = new URLSearchParams({
        OrderTrackingId: reference ?? '',
        OrderMerchantReference: orderNumber ?? order?.orderNumber ?? '',
      });
      router.replace(`/payment/pesapal/return?${sp.toString()}`);
    } else {
      // A failed M-Pesa attempt only fails the transaction — the order stays
      // `pending` and payable — so the order page cannot tell from the order
      // alone that this attempt just failed. Say so, so it shows the failure
      // and "Pay again" rather than a fresh "Awaiting payment".
      router.replace(`/order-confirmation/${orderId}${failed ? '?payment=failed' : ''}`);
    }
  }

  async function simulate(outcome) {
    if (!reference) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.payments.mockComplete({ reference, outcome });
      finish(result.orderNumber, !result.paid && outcome === 'failure');
    } catch (err) {
      setError(paymentErrorMessage(err, 'The simulated payment could not be completed.'));
      setBusy(false);
    }
  }

  if (config.loaded && config.mode !== 'mock') {
    return (
      <Shell>
        <h1 className="text-brand-blue mb-2 text-[22px] font-black">Test payments are off</h1>
        <p className="text-[14px] text-gray-500">
          This screen only works while the store is in test-payment mode.
        </p>
      </Shell>
    );
  }

  return (
    <Shell>
      <p className="mb-2 inline-block rounded-full bg-amber-100 px-4 py-1 text-[12px] font-bold uppercase tracking-wider text-amber-900">
        Test payment — no real money
      </p>
      <h1 className="text-brand-blue mb-1 text-[24px] font-black">
        {method === 'pesapal' ? 'Pesapal (simulated)' : 'M-Pesa (simulated)'}
      </h1>
      {order ? (
        <p className="mb-6 text-[14px] text-gray-600">
          Order <strong>{order.orderNumber}</strong> ·{' '}
          <strong>{kes(order.totalKes, { precise: true })}</strong>
        </p>
      ) : (
        <p className="mb-6 text-[14px] text-gray-400">Loading order…</p>
      )}
      {!reference ? (
        <p role="alert" className="mb-4 text-[13px] text-red-600">
          Missing payment reference — start the payment again from your order.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700">
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-3">
        <button
          type="button"
          disabled={busy || !reference || !config.loaded}
          onClick={() => simulate('success')}
          className="h-12 rounded-full bg-green-600 text-[15px] font-bold text-white hover:bg-green-700 disabled:opacity-50"
        >
          Simulate success
        </button>
        <button
          type="button"
          disabled={busy || !reference || !config.loaded}
          onClick={() => simulate('failure')}
          className="h-12 rounded-full bg-red-600 text-[15px] font-bold text-white hover:bg-red-700 disabled:opacity-50"
        >
          Simulate failure
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => router.replace(orderId ? `/order-confirmation/${orderId}` : '/profile')}
          className="h-12 rounded-full border border-gray-300 text-[15px] font-bold text-gray-700 hover:bg-gray-50"
        >
          Cancel
        </button>
      </div>
    </Shell>
  );
}

function Shell({ children }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f4f6f8] px-4 pb-16 pt-24">
      <div className="w-full max-w-md rounded-[24px] border-2 border-dashed border-amber-300 bg-white p-8 text-center shadow-sm">
        {children}
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <TestPayment />
    </Suspense>
  );
}
