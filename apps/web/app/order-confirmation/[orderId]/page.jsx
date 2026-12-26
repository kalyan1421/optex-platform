'use client';

import React, { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { formatKesNumber } from '@optex/ui/lib/format';
import { kes } from '@/lib/money';
import Price from '@/components/ui/Price';
import { describeLens } from '@/lib/lenses';
import { getProductImageUrl } from '@/lib/product-image';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { signInPath } from '@/lib/same-site-path';
import { paymentState } from '@/lib/payments';
import { describeOrderDelivery, placeLine } from '@/lib/delivery';
import TestModeBanner from '@/components/payments/TestModeBanner';
import OrderPaymentPanel from '@/components/payments/OrderPaymentPanel';
import BuyAgainButton from '@/components/orders/BuyAgainButton';
import { PAYMENT_METHOD_LABELS, paymentMethodLabel } from '@/lib/payment-labels';
import { customerErrorMessage } from '@/lib/errors';

// ─── Icons ────────────────────────────────────────────────────────────────────

const CheckCircleIcon = () => (
  <svg
    className="h-20 w-20 text-green-500"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
    />
  </svg>
);

const ClockIcon = () => (
  <svg
    className="h-20 w-20 text-yellow-500"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 6v6l4 2m5-2a9 9 0 11-18 0 9 9 0 0118 0z"
    />
  </svg>
);

const AlertIcon = () => (
  <svg
    className="h-20 w-20 text-red-500"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z"
    />
  </svg>
);

const CashIcon = () => (
  <svg
    className="h-20 w-20 text-green-600"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M2.25 18.75a60.07 60.07 0 0115.797 2.101c.727.198 1.453-.342 1.453-1.096V18.75M3.75 4.5v.75A.75.75 0 013 6h-.75m0 0v-.375c0-.621.504-1.125 1.125-1.125H20.25M2.25 6v9m18-10.5v.75c0 .414.336.75.75.75h.75m-1.5-1.5h.375c.621 0 1.125.504 1.125 1.125v9.75c0 .621-.504 1.125-1.125 1.125h-.375m1.5-1.5H21a.75.75 0 00-.75.75v.75m0 0H3.75m0 0h-.375a1.125 1.125 0 01-1.125-1.125V15m1.5 1.5v-.75A.75.75 0 003 15h-.75M15 10.5a3 3 0 11-6 0 3 3 0 016 0zm3 0h.008v.008H18V10.5zm-12 0h.008v.008H6V10.5z"
    />
  </svg>
);

const ShoppingBagIcon = () => (
  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"
    />
  </svg>
);

const ListIcon = () => (
  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
    />
  </svg>
);

const LocationIcon = () => (
  <svg
    className="text-brand-blue h-4 w-4"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
    />
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
  </svg>
);

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('en-KE', {
    timeZone: 'Africa/Nairobi',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const PAYMENT_BADGE = {
  mpesa: { label: PAYMENT_METHOD_LABELS.mpesa, cls: 'bg-green-50 text-green-700 border-green-200' },
  pesapal: {
    label: PAYMENT_METHOD_LABELS.pesapal,
    cls: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  cod: { label: PAYMENT_METHOD_LABELS.cod, cls: 'bg-amber-50 text-amber-700 border-amber-200' },
};

const PAYMENT_STATUS_BADGE = {
  paid: { label: 'Paid', cls: 'bg-green-50 text-green-700 border-green-200' },
  pending: { label: 'Awaiting payment', cls: 'bg-yellow-50 text-yellow-700 border-yellow-200' },
  failed: { label: 'Payment failed', cls: 'bg-red-50 text-red-700 border-red-200' },
  refunded: { label: 'Refunded', cls: 'bg-gray-50 text-gray-700 border-gray-200' },
  partially_refunded: {
    label: 'Partly refunded',
    cls: 'bg-gray-50 text-gray-700 border-gray-200',
  },
  cod: { label: 'Pay on delivery', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  expired: { label: 'Expired', cls: 'bg-gray-50 text-gray-600 border-gray-200' },
  cancelled: { label: 'Cancelled', cls: 'bg-gray-50 text-gray-600 border-gray-200' },
};

/**
 * Heading per payment state. Never "Order Confirmed!" for money we have not
 * received — that used to be shown to every order, paid or not.
 */
function headingFor(state, totalLabel, atBranch) {
  switch (state) {
    case 'paid':
      return {
        icon: <CheckCircleIcon />,
        title: 'Order Confirmed!',
        sub: 'Payment received. Thank you for shopping with Optex Opticians.',
      };
    case 'cod':
      return {
        icon: <CashIcon />,
        title: 'Order placed',
        sub: atBranch
          ? `Pay ${totalLabel} at the branch. We'll contact you when it's ready to collect.`
          : `Pay ${totalLabel} on delivery. We'll contact you when it's on its way.`,
      };
    case 'failed':
      return {
        icon: <AlertIcon />,
        title: 'Payment not completed',
        sub: 'Your order is saved, but we have not received payment. You can try again below.',
      };
    case 'expired':
      return {
        icon: <AlertIcon />,
        title: 'Payment window expired',
        sub: 'The time to pay for this order has passed, and it will be cancelled. If you already paid, please do not pay again: contact us and we will put it right.',
      };
    case 'cancelled':
      return {
        icon: <AlertIcon />,
        title: 'Order cancelled',
        sub: 'This order has been cancelled. If you paid for it, the payment will be refunded.',
      };
    case 'refunded':
      return { icon: <AlertIcon />, title: 'Order refunded', sub: 'This order was refunded.' };
    default:
      return {
        icon: <ClockIcon />,
        title: 'Awaiting payment',
        sub: 'Your order is reserved. Complete the payment below to confirm it.',
      };
  }
}

function toDisplayOrder(detail) {
  return {
    id: detail.id,
    order_number: detail.orderNumber,
    total_kes: detail.totalKes,
    refunded_kes: Number(detail.refundedKes ?? 0),
    subtotal_kes: detail.subtotalKes,
    discount_kes: Number(detail.discountKes ?? 0),
    promo_code: detail.promoCode ?? null,
    at_branch: detail.delivery?.option === 'pickup',
    vat_kes: detail.vatKes,
    shipping_kes: detail.shippingKes,
    status: detail.status,
    payment_status: detail.paymentStatus,
    payment_method: detail.paymentMethod,
    // Receipt/reference for the payment, when the API supplies one (M-Pesa
    // receipt, COD-<order_number>, …). Read defensively until it is part of
    // `OrderDetail`.
    payment_reference: detail.paymentReference ?? detail.mpesaReceipt ?? null,
    shipping: detail.shipping,
    // SPEC-12 F: pickup station / same-day line, or null.
    delivery_note: describeOrderDelivery(detail.delivery),
    created_at: detail.createdAt,
    order_items: (detail.items ?? []).map((item) => ({
      id: item.id,
      quantity: item.quantity,
      unit_price_kes: item.unitPriceKes,
      lens: item.lens ?? null,
      product: item.product
        ? { name: item.product.name, images: item.product.image ? [item.product.image] : [] }
        : null,
    })),
  };
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function Page() {
  const { orderId } = useParams();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [loading, setLoading] = useState(true);
  const [order, setOrder] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [paymentStatus, setPaymentStatus] = useState(null);
  // The API's own shape, which the payment panel and `paymentState` use.
  const [detail, setDetail] = useState(null);
  const userId = user?.id ?? null;

  const applyDetail = React.useCallback((d) => {
    setDetail(d);
    setOrder(toDisplayOrder(d));
    setPaymentStatus(d.paymentStatus);
  }, []);

  // `?payment=failed` — set by the test-payment screen after a simulated
  // M-Pesa failure. A failed attempt leaves the order itself `pending`, so
  // without this hint the page would greet the customer with a plain
  // "Awaiting payment" and no word about what just happened. Read after mount
  // (not `useSearchParams`) so the page needs no Suspense boundary.
  const [attemptFailed, setAttemptFailed] = useState(false);
  useEffect(() => {
    setAttemptFailed(new URLSearchParams(window.location.search).get('payment') === 'failed');
  }, []);

  const pollRef = useRef(null);
  // After this many checks (two minutes) the page keeps asking, but slowly.
  const FAST_POLLS = 24;

  // ── Auth + initial fetch ────────────────────────────────────────────────────
  useEffect(() => {
    if (authLoading) return;
    if (!userId) {
      router.push(signInPath(`/order-confirmation/${orderId}`));
      return;
    }
    let cancelled = false;
    api.orders
      .get(orderId)
      .then((d) => {
        if (!cancelled) applyDetail(d);
      })
      .catch((error) => {
        if (cancelled) return;
        if (error?.status === 404) setNotFound(true);
        else setLoadError(customerErrorMessage(error, 'Could not load this order.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, router, userId, authLoading, applyDetail]);

  // ── Pending-payment poller ──────────────────────────────────────────────
  // Webhooks and the reconcile cron settle payments independently of this
  // page; polling the order picks that up for both M-Pesa and Pesapal.
  const orderState = detail ? paymentState(detail) : null;
  const state = orderState === 'pending' && attemptFailed ? 'failed' : orderState;

  // Show the "time has passed" state when it happens, not at the next answer.
  const [, setTimeUp] = useState(0);
  const expiresAt = detail?.expiresAt;
  useEffect(() => {
    const left = expiresAt ? Date.parse(expiresAt) - Date.now() : 0;
    if (!(left > 0)) return undefined;
    const timer = setTimeout(() => setTimeUp((n) => n + 1), Math.min(left + 500, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [expiresAt]);

  useEffect(() => {
    // 'expired' too: a payment made in the last moment can still arrive.
    if (!['pending', 'failed', 'expired'].includes(state)) return undefined;
    let ticks = 0;
    pollRef.current = setInterval(async () => {
      ticks += 1;
      if (ticks > FAST_POLLS && ticks % 3 !== 0) return;
      try {
        const d = await api.orders.get(orderId);
        if (d.paymentStatus !== paymentStatus || d.status !== detail?.status) applyDetail(d);
      } catch (error) {
        console.error('Could not refresh payment status:', error);
      }
    }, 5000);
    return () => clearInterval(pollRef.current);
  }, [state, orderId, paymentStatus, detail?.status, applyDetail]);

  // ── Loading state ───────────────────────────────────────────────────────────
  if (loading) {
    return (
      // Distinct keys on the loading and loaded roots: without them React
      // reuses these <div>s for the order and the browser scores the swap as
      // the spinner box shifting (measured CLS 0.32 on this page).
      <div
        key="loading"
        className="flex min-h-screen items-center justify-center bg-[#f4f6f8] pt-24"
      >
        <div className="flex flex-col items-center gap-4">
          <svg className="text-brand-blue h-10 w-10 animate-spin" fill="none" viewBox="0 0 24 24">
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
          <p className="text-[14px] font-medium text-gray-500">Loading your order…</p>
        </div>
      </div>
    );
  }

  // ── 404 state ───────────────────────────────────────────────────────────────
  if (notFound) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f6f8] pt-24">
        <div className="mx-4 w-full max-w-md rounded-[24px] border border-gray-100 bg-white p-10 text-center shadow-sm sm:rounded-[32px]">
          <div className="mb-4 text-6xl">🔍</div>
          <h2 className="text-brand-blue mb-2 text-[24px] font-black">Order Not Found</h2>
          <p className="mb-8 text-[14px] text-gray-500">
            We couldn't find an order matching this link. It may have been removed or the link may
            be incorrect.
          </p>
          <button
            onClick={() => router.push('/profile')}
            className="bg-brand-blue rounded-full px-8 py-3.5 text-[14px] font-bold text-white transition-colors hover:bg-blue-900"
          >
            View Order History
          </button>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f6f8] pt-24">
        <div className="mx-4 w-full max-w-md rounded-[24px] border border-gray-100 bg-white p-10 text-center shadow-sm">
          <h2 className="text-brand-blue mb-2 text-[24px] font-black">
            We could not load your order
          </h2>
          <p className="mb-8 text-[14px] text-gray-500">{loadError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="bg-brand-blue rounded-full px-8 py-3.5 text-[14px] font-bold text-white transition-colors hover:bg-blue-900"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  // ── Derived display values ──────────────────────────────────────────────────
  const pmBadge = PAYMENT_BADGE[order.payment_method] ?? {
    label: paymentMethodLabel(order.payment_method),
    cls: 'bg-gray-50 text-gray-600 border-gray-200',
  };
  // Declared before its first use: reading a `const` earlier in the same
  // scope is a TDZ ReferenceError that took down every confirmation page.
  const psBadgeKey =
    state === 'paid' || state === 'pending' || state === 'failed' ? paymentStatus : state;
  const badge = PAYMENT_STATUS_BADGE[psBadgeKey] ?? {
    label: paymentStatus,
    cls: 'bg-gray-50 text-gray-600 border-gray-200',
  };
  const psBadge =
    state === 'cod' && order.at_branch ? { ...badge, label: 'Pay at the branch' } : badge;
  const total0 = Number(order.total_kes ?? 0);
  const heading = headingFor(state, kes(total0, { precise: true }), order.at_branch);
  const shipping = order.shipping ?? {};
  const subtotal = Number(order.subtotal_kes ?? 0);
  const vat = Number(order.vat_kes ?? 0);
  const total = Number(order.total_kes ?? 0);
  const refunded = Number(order.refunded_kes ?? 0);

  return (
    <div key="order" className="min-h-screen bg-[#f4f6f8] pb-16 pt-8 sm:pb-24 sm:pt-12">
      <div className="site-container mx-auto max-w-2xl px-4">
        <TestModeBanner className="mb-5" />
        {/* ── Confirmation Card ── */}
        <div className="overflow-hidden rounded-[24px] border border-gray-100 bg-white shadow-sm sm:rounded-[32px]">
          {/* Header strip */}
          <div className="bg-brand-blue px-6 py-5 sm:px-10 sm:py-7">
            <p className="mb-1 text-[12px] font-bold uppercase tracking-widest text-blue-200">
              Optex Opticians
            </p>
            <p className="text-[13px] font-medium text-blue-100">Order Receipt</p>
          </div>

          {/* Main content */}
          <div className="p-6 sm:p-10">
            {/* Green checkmark + heading */}
            <div className="mb-8 flex flex-col items-center text-center sm:mb-10">
              {heading.icon}
              <h1
                className="text-brand-blue mt-4 text-[28px] font-black leading-tight sm:text-[34px]"
                data-testid="order-heading"
              >
                {heading.title}
              </h1>
              <p className="mt-2 text-[14px] font-medium text-gray-500 sm:text-[15px]">
                {heading.sub}
              </p>
              <p className="mt-1 text-[13px] text-gray-400">
                Placed on {formatDate(order.created_at)}
              </p>

              {/* Order number */}
              <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-gray-200 bg-[#f4f6f8] px-5 py-2.5">
                <span className="text-[12px] font-bold uppercase tracking-widest text-gray-400">
                  Order
                </span>
                <span className="text-brand-blue text-[16px] font-black">{order.order_number}</span>
              </div>
            </div>

            {/* Badges row. A cash-on-delivery order used to show "Cash on
                Delivery" beside "Pay on delivery" (phone audit R15); the
                status chip says both, so the method chip is left out. */}
            <div className="mb-8 flex flex-wrap items-center justify-center gap-2">
              {psBadgeKey !== 'cod' && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-bold uppercase tracking-wider ${pmBadge.cls}`}
                >
                  {pmBadge.label}
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-bold uppercase tracking-wider ${psBadge.cls}`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${state === 'paid' ? 'bg-green-500' : state === 'failed' || state === 'expired' || state === 'cancelled' ? 'bg-red-500' : 'bg-yellow-500'}`}
                />
                {psBadge.label}
              </span>
            </div>

            {/* Pay / pay again while the order still accepts payment */}
            {(state === 'pending' || state === 'failed') && detail ? (
              <div className="mb-8">
                <OrderPaymentPanel
                  key={state}
                  order={detail}
                  initialError={
                    state === 'failed' ? 'The last payment attempt did not go through.' : ''
                  }
                  onOrderChange={applyDetail}
                  onPaid={applyDetail}
                />
              </div>
            ) : null}

            {state === 'expired' && (
              <div className="mb-8 text-center">
                <p className="mb-3 text-[14px] text-gray-500">
                  You can put the same items back in your cart and order again.
                </p>
                <BuyAgainButton orderId={order.id} />
              </div>
            )}

            {/* Payment receipt */}
            {state === 'paid' && order.payment_reference ? (
              <div
                className="mb-8 rounded-2xl border border-green-200 bg-green-50 px-5 py-4"
                data-testid="payment-receipt"
              >
                <p className="mb-0.5 text-[13px] font-bold text-green-700">
                  {order.payment_method === 'mpesa'
                    ? 'M-Pesa payment received'
                    : 'Payment received'}
                </p>
                <p className="text-[12px] text-green-600">
                  Receipt: <span className="font-black">{order.payment_reference}</span>
                </p>
              </div>
            ) : null}

            {/* Divider */}
            <div className="mb-8 border-t border-gray-100" />

            {/* Order items */}
            <div className="mb-8">
              <h3 className="mb-5 text-[12px] font-bold uppercase tracking-widest text-gray-400">
                Items Ordered
              </h3>
              <div className="flex flex-col gap-4">
                {(order.order_items ?? []).map((item) => {
                  const product = item.product ?? {};
                  const hasImage = Array.isArray(product.images) && product.images.length > 0;
                  return (
                    <div key={item.id} className="flex items-center gap-4">
                      <div className="relative h-16 w-16 flex-shrink-0 overflow-hidden rounded-xl border border-gray-100 bg-gray-50">
                        {hasImage ? (
                          <Image
                            src={getProductImageUrl(product, undefined, '200')}
                            alt={product.name}
                            fill
                            sizes="64px"
                            className="object-contain p-2"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-2xl text-gray-300">
                            👓
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-brand-blue truncate text-[14px] font-bold leading-tight">
                          {product.name ?? 'Product'}
                        </p>
                        {item.lens && (
                          <p className="mt-0.5 text-[12px] text-gray-500">
                            {describeLens(item.lens)}
                          </p>
                        )}
                        <p className="mt-0.5 text-[12px] text-gray-400">Qty: {item.quantity}</p>
                      </div>
                      <p className="text-brand-blue flex-shrink-0 text-[14px] font-bold">
                        {kes(Number(item.unit_price_kes) * item.quantity, { precise: true })}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Totals */}
            <div className="mb-8 space-y-3 rounded-2xl border border-gray-100 bg-[#f8fafc] p-5 sm:p-6">
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-medium text-gray-500">Subtotal</span>
                <span className="text-brand-blue font-medium">
                  {kes(subtotal, { precise: true })}
                </span>
              </div>
              {order.discount_kes > 0 && (
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-medium text-gray-500">
                    Discount{order.promo_code ? ` (${order.promo_code})` : ''}
                  </span>
                  <span className="font-medium text-green-700">
                    - {kes(order.discount_kes, { precise: true })}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-medium text-gray-500">Delivery</span>
                <span className="font-medium text-gray-500">
                  {Number(order.shipping_kes) > 0
                    ? kes(Number(order.shipping_kes), { precise: true })
                    : 'FREE'}
                </span>
              </div>
              <div className="flex items-center justify-between text-[13px]">
                <span className="font-medium text-gray-500">VAT (16%)</span>
                <span className="text-brand-blue font-medium">{kes(vat, { precise: true })}</span>
              </div>
              <div className="flex items-end justify-between border-t border-gray-200 pt-3">
                <span className="text-brand-blue text-[16px] font-bold">Total</span>
                {/* R7: "KES" the same size as the number. */}
                <Price amount={total} size="lg" precise />
              </div>
              {refunded > 0 && (
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-medium text-gray-500">Refunded</span>
                  <span className="font-bold text-gray-700">
                    Refunded KES {formatKesNumber(refunded)}
                  </span>
                </div>
              )}
            </div>

            {/* Shipping address */}
            {(shipping.name || shipping.address) && (
              <div className="mb-8">
                <div className="mb-3 flex items-center gap-2">
                  <LocationIcon />
                  <h3 className="text-[12px] font-bold uppercase tracking-widest text-gray-400">
                    Shipping Address
                  </h3>
                </div>
                <div className="rounded-2xl border border-gray-100 bg-[#f8fafc] px-5 py-4 text-[14px] leading-relaxed text-gray-700">
                  {shipping.name && <p className="text-brand-blue font-bold">{shipping.name}</p>}
                  {shipping.address && <p>{shipping.address}</p>}
                  {(shipping.city || shipping.county) && (
                    <p>{placeLine(shipping.city, shipping.county)}</p>
                  )}
                  {shipping.phone && <p className="mt-1 text-gray-500">{shipping.phone}</p>}
                  {order.delivery_note && (
                    <p className="text-brand-blue mt-1 font-bold">{order.delivery_note}</p>
                  )}
                </div>
              </div>
            )}

            {/* Receipt + tracking */}
            <div className="mb-4 flex flex-wrap justify-center gap-4 text-[13px] font-bold">
              <Link href={`/orders/${order.id}/tracking`} className="text-brand-blue underline">
                Track this order
              </Link>
              <Link href={`/orders/${order.id}/receipt`} className="text-brand-blue underline">
                Printable receipt
              </Link>
            </div>

            {/* CTA buttons */}
            <div className="flex flex-col gap-3 pt-2 sm:flex-row">
              <button
                type="button"
                onClick={() => router.push('/shop')}
                className="bg-brand-blue hover:bg-brand-blue-deep flex flex-1 items-center justify-center gap-2 rounded-full py-4 text-[14px] font-bold text-white shadow-lg transition-colors"
              >
                <ShoppingBagIcon />
                Continue Shopping
              </button>
              <button
                type="button"
                onClick={() => router.push('/profile')}
                className="border-brand-blue text-brand-blue flex flex-1 items-center justify-center gap-2 rounded-full border-2 py-4 text-[14px] font-bold transition-colors hover:bg-blue-50"
              >
                <ListIcon />
                View Order History
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
