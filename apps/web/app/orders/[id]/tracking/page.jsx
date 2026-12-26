'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { formatKesNumber } from '@optex/ui/lib/format';
import { kes } from '@/lib/money';
import { describeLens } from '@/lib/lenses';
import { getProductImageUrl } from '@/lib/product-image';
import CancelOrder from '@/components/orders/CancelOrder';
import BuyAgainButton from '@/components/orders/BuyAgainButton';
import { api } from '@/lib/api';
import { signInPath } from '@/lib/same-site-path';
import { countyKey, describeOrderDelivery, placeLine } from '@/lib/delivery';
import { isPayable } from '@/lib/payments';
import { paymentMethodLabel } from '@/lib/payment-labels';
import { customerErrorMessage } from '@/lib/errors';

// ── Icons ──────────────────────────────────────────────────────────────────

const CheckIcon = () => (
  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
  </svg>
);

const ClockIcon = () => (
  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
    />
  </svg>
);

const TruckIcon = () => (
  <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M9 17a2 2 0 11-4 0 2 2 0 014 0zm10 0a2 2 0 11-4 0 2 2 0 014 0M1 3h15v13H1V3zm14 0l3 4v10h-3V7"
    />
  </svg>
);

const PackageIcon = () => (
  <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
    />
  </svg>
);

const BackArrowIcon = () => (
  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
  </svg>
);

const XCircleIcon = () => (
  <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"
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

const MpesaIcon = () => (
  <svg
    className="h-4 w-4 text-green-600"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z"
    />
  </svg>
);

// ── Status helpers ─────────────────────────────────────────────────────────

const STAGES = [
  { key: 'order_placed', label: 'Order Placed' },
  // `received` means the shop has the order: paid for online orders, but a
  // cash-on-delivery order starts here with payment still pending, so the
  // stage must not claim the payment was confirmed.
  { key: 'payment_confirmed', label: 'Order Confirmed' },
  { key: 'processing', label: 'Processing' },
  { key: 'dispatched', label: 'Dispatched' },
  { key: 'delivered', label: 'Delivered' },
];

// Returns index of last completed stage (0-based). -1 = nothing reached yet.
function getActiveStageIndex(status) {
  switch (status) {
    case 'pending_payment':
      return 0;
    case 'received':
      return 1;
    case 'processing':
      return 2;
    case 'dispatched':
      return 3;
    case 'delivered':
      return 4;
    default:
      return -1;
  }
}

// SPEC-12 A: which `order_status` value marks each storefront stage. "Order
// Placed" is the order's own created_at; the rest come from the status history
// the tracking endpoint returns. A stage with no recorded time shows no date.
const STAGE_STATUS = {
  payment_confirmed: 'received',
  processing: 'processing',
  dispatched: 'dispatched',
  delivered: 'delivered',
};

/** First time the order entered each status, from `tracking.history`. */
function firstReached(history) {
  const out = {};
  for (const entry of history ?? []) {
    if (entry?.status && entry.at && !(entry.status in out)) out[entry.status] = entry.at;
  }
  return out;
}

function stageDate(stageKey, order) {
  if (stageKey === 'order_placed') return order.created_at ?? null;
  const status = STAGE_STATUS[stageKey];
  return (status && order.reached_at?.[status]) || null;
}

/**
 * Stage labels from `tracking.stages`, by key. The API words a branch-pickup
 * order's last two stages "On its way" / "Collected" (`isBranchPickup()` in
 * apps/api orders.service.ts), so the page takes its labels rather than keeping
 * a second copy of that rule. Only the stages that share a key with the API's
 * change: "Order Placed" has no API stage, and the API's `received` maps to
 * "Order Confirmed", whose wording stays the page's own (see STAGES). If the
 * tracking call fails, the defaults in STAGES stand.
 */
function stageLabels(tracking) {
  const out = {};
  for (const stage of tracking?.stages ?? []) {
    if (stage?.key && typeof stage.label === 'string' && stage.label) out[stage.key] = stage.label;
  }
  return out;
}

const PAYMENT_STATUS_STYLES = {
  paid: 'bg-green-50 text-green-700 border-green-200',
  pending: 'bg-yellow-50 text-yellow-700 border-yellow-200',
  failed: 'bg-red-50 text-red-700 border-red-200',
  refunded: 'bg-gray-50 text-gray-600 border-gray-200',
  partially_refunded: 'bg-gray-50 text-gray-600 border-gray-200',
};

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

function formatDateShort(iso) {
  return new Date(iso).toLocaleDateString('en-KE', {
    timeZone: 'Africa/Nairobi',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

// ── Main Page ──────────────────────────────────────────────────────────────

export default function OrderTrackingPage() {
  const router = useRouter();
  const params = useParams();
  const orderId = params?.id;
  const { user, loading: authLoading } = useAuth();
  // Keyed on the id: Supabase hands out a new user object on every token refresh.
  const userId = user?.id ?? null;
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!authLoading && !userId) {
      router.push(signInPath(`/orders/${orderId}/tracking`));
      return;
    }
    if (!userId || !orderId) return;

    let cancelled = false;
    Promise.all([
      api.orders.get(orderId),
      // Stage dates and the pickup wording of the stage labels. The page still
      // renders, with no dates and the default labels, if this fails.
      api.orders.tracking(orderId).catch(() => null),
    ])
      .then(([detail, tracking]) => {
        if (cancelled) return;
        setOrder({
          id: detail.id,
          order_number: detail.orderNumber,
          status: detail.status,
          payment_status: detail.paymentStatus,
          payment_method: detail.paymentMethod,
          mpesa_ref: null,
          total_kes: detail.totalKes,
          refunded_kes: Number(detail.refundedKes ?? 0),
          created_at: detail.createdAt,
          reached_at: firstReached(tracking?.history),
          stage_labels: stageLabels(tracking),
          shipping: detail.shipping,
          // SPEC-12 F: pickup station / same-day line, or null.
          delivery_note: describeOrderDelivery(detail.delivery),
          home_delivery: (detail.delivery?.option ?? 'delivery') === 'delivery',
          can_pay: isPayable(detail),
          order_items: (detail.items ?? []).map((item) => ({
            id: item.id,
            quantity: item.quantity,
            unit_price_kes: item.unitPriceKes,
            lens: item.lens ?? null,
            product: item.product
              ? {
                  name: item.product.name,
                  images: item.product.image ? [item.product.image] : [],
                }
              : null,
          })),
        });
      })
      .catch((e) => {
        // A missing order stays missing: that screen has no "Try again".
        if (cancelled || e?.status === 404) return;
        setError(customerErrorMessage(e, 'Please try again in a moment.'));
      })
      .finally(() => setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [userId, authLoading, orderId, router]);

  if (authLoading || loading) {
    return (
      // Distinct keys on the loading and loaded roots: without them React
      // reuses these <div>s for the order and the browser scores the swap as
      // the spinner box shifting (measured CLS 0.38 on this page).
      <div
        key="loading"
        className="flex min-h-screen items-center justify-center bg-[#f4f6f8] pb-16 pt-[15px]"
      >
        <div className="flex flex-col items-center gap-4">
          <div className="border-brand-blue h-12 w-12 animate-spin rounded-full border-4 border-t-transparent" />
          <p className="text-[14px] font-medium text-gray-500">Loading order details…</p>
        </div>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f6f8] pb-16 pt-[15px]">
        <div className="mx-4 max-w-sm rounded-[24px] border border-gray-100 bg-white p-10 text-center shadow-sm">
          <div className="mb-4 flex justify-center text-red-400">
            <XCircleIcon />
          </div>
          <h2 className="mb-2 text-[18px] font-bold text-[#1a1a1a]">
            {error ? 'Could not load this order' : 'Order not found'}
          </h2>
          <p className="mb-6 text-[13px] text-gray-400">
            {error ?? 'This order does not exist or you do not have access to it.'}
          </p>
          {error ? (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="bg-brand-blue inline-flex items-center gap-2 rounded-full px-6 py-3 text-[13px] font-bold text-white transition-colors hover:bg-[#1e2461]"
            >
              Try again
            </button>
          ) : (
            <Link
              href="/profile"
              className="bg-brand-blue inline-flex items-center gap-2 rounded-full px-6 py-3 text-[13px] font-bold text-white transition-colors hover:bg-[#1e2461]"
            >
              <BackArrowIcon />
              Back to Profile
            </Link>
          )}
        </div>
      </div>
    );
  }

  const isCancelled = order.status === 'cancelled';
  const activeStageIndex = getActiveStageIndex(order.status);
  const stages = STAGES.map((stage) => ({
    ...stage,
    label: order.stage_labels[stage.key] ?? stage.label,
  }));
  const orderItems = order.order_items ?? [];
  // The column is `shipping`, not `shipping_address`. Selecting the wrong name
  // made PostgREST reject the whole query, so this page rendered "Order not
  // found" for every order — the select fails, so nothing loads at all.
  const shippingAddr = order.shipping;

  return (
    <div key="order" className="min-h-screen bg-[#f4f6f8] pb-16 pt-[15px] sm:pb-24">
      <div className="site-container mx-auto max-w-4xl">
        {/* Back nav */}
        <div className="mb-6">
          <Link
            href="/profile"
            className="hover:text-brand-blue inline-flex items-center gap-2 text-[13px] font-bold uppercase tracking-widest text-gray-400 transition-colors"
          >
            <BackArrowIcon />
            Back to Profile
          </Link>
          <Link
            href={`/orders/${order.id}/receipt`}
            className="text-brand-blue ml-6 inline-flex items-center gap-2 text-[13px] font-bold uppercase tracking-widest hover:underline"
          >
            View receipt
          </Link>
        </div>

        {/* Header Card */}
        <div className="relative mb-8 overflow-hidden rounded-[24px] border border-gray-100 bg-white p-6 shadow-sm sm:rounded-[32px] sm:p-10">
          <div className="pointer-events-none absolute right-[-20px] top-[-20px] opacity-[0.03]">
            <TruckIcon />
          </div>

          <div className="mb-2 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <div className="bg-brand-blue mb-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-white">
                <PackageIcon />
                <span className="text-[12px] font-bold uppercase tracking-widest">
                  Order Tracking
                </span>
              </div>
              <h1 className="text-brand-blue text-[28px] font-black leading-tight sm:text-[36px]">
                Order #{order.order_number}
              </h1>
            </div>
            <div className="flex flex-col items-start gap-2 sm:items-end">
              <span
                className={`inline-flex items-center rounded-lg border px-3 py-1.5 text-[12px] font-bold uppercase tracking-wider ${PAYMENT_STATUS_STYLES[order.payment_status] ?? 'border-gray-200 bg-gray-50 text-gray-600'}`}
              >
                Payment: {order.payment_status?.replace(/_/g, ' ')}
              </span>
              <span className="text-[12px] font-medium text-gray-400">
                Placed {formatDateShort(order.created_at)}
              </span>
            </div>
          </div>

          {/* Payment details row */}
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-gray-100 pt-4">
            <div className="flex items-center gap-2 rounded-xl border border-gray-100 bg-[#f8fafc] px-3 py-2">
              <MpesaIcon />
              <span className="text-[12px] font-bold text-gray-600">
                {paymentMethodLabel(order.payment_method)}
              </span>
            </div>
            {order.mpesa_ref && (
              <div className="flex items-center gap-2 rounded-xl border border-green-100 bg-green-50 px-3 py-2">
                <span className="text-[12px] font-bold uppercase tracking-wider text-green-600">
                  M-Pesa Ref:
                </span>
                <span className="font-mono text-[12px] font-black text-green-800">
                  {order.mpesa_ref}
                </span>
              </div>
            )}
            <div className="ml-auto flex items-center gap-1">
              <span className="text-[12px] font-bold uppercase text-gray-400">Total:</span>
              <span className="mr-1 text-[12px] font-bold uppercase text-gray-400">KES</span>
              <span className="text-brand-blue text-[20px] font-black">
                {formatKesNumber(order.total_kes)}
              </span>
            </div>
            {order.refunded_kes > 0 && (
              <div className="flex w-full items-center justify-end gap-1">
                <span className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 text-[12px] font-bold text-gray-700">
                  Refunded KES {formatKesNumber(order.refunded_kes)}
                </span>
              </div>
            )}
          </div>

          {order.can_pay && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4">
              <p className="text-[14px] text-gray-600">This order is waiting for your payment.</p>
              <Link
                href={`/order-confirmation/${order.id}`}
                className="bg-brand-blue rounded-full px-6 py-3 text-[14px] font-bold text-white transition-colors hover:bg-[#1e2461]"
              >
                Pay now
              </Link>
            </div>
          )}

          {/* SPEC-06 R1 — request cancellation from the tracking page. The
              component decides nothing: it renders whatever the API says, and
              shows nothing at all once the order is cancelled. */}
          {!isCancelled && (
            <div className="mt-4 border-t border-gray-100 pt-4">
              <CancelOrder orderId={order.id} onChanged={() => window.location.reload()} />
            </div>
          )}

          {/* SPEC-06 R10 — reorder, most useful straight after a cancellation. */}
          {orderItems.length > 0 && (
            <div className="mt-4 border-t border-gray-100 pt-4">
              <BuyAgainButton orderId={order.id} />
            </div>
          )}
        </div>

        {/* Cancelled Banner */}
        {isCancelled && (
          <div className="mb-8 flex items-center gap-4 rounded-[20px] border border-red-200 bg-red-50 p-6">
            <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full bg-red-100">
              <XCircleIcon />
            </div>
            <div>
              <h3 className="mb-1 text-[16px] font-black text-red-700">Order Cancelled</h3>
              {order.reached_at?.cancelled && (
                <p className="mb-1 text-[12px] font-medium text-red-600">
                  {formatDate(order.reached_at.cancelled)}
                </p>
              )}
              <p className="text-[13px] text-red-500">
                This order has been cancelled. If you have any questions, please contact us.
              </p>
            </div>
          </div>
        )}

        {/* Status Timeline */}
        {!isCancelled && (
          <div className="mb-8 rounded-[24px] border border-gray-100 bg-white p-6 shadow-sm sm:rounded-[32px] sm:p-10">
            <div className="mb-8 flex items-center gap-3">
              <ClockIcon />
              <h2 className="text-[14px] font-bold uppercase tracking-wide text-[#1a1a1a]">
                Order Status
              </h2>
            </div>

            {/* Desktop: horizontal timeline */}
            <div className="relative hidden items-start justify-between sm:flex">
              {/* Connector lines — rendered as absolute background spans */}
              <div className="pointer-events-none absolute left-0 right-0 top-[20px] flex items-center px-[40px]">
                {stages.slice(0, -1).map((_, i) => {
                  const lineActive = i < activeStageIndex;
                  return (
                    <div
                      key={i}
                      className={`mx-2 h-[3px] flex-1 rounded-full transition-colors duration-300 ${
                        lineActive ? 'bg-brand-blue' : 'bg-gray-200'
                      }`}
                    />
                  );
                })}
              </div>

              {stages.map((stage, i) => {
                const reached = i <= activeStageIndex;
                const isActive = i === activeStageIndex;
                return (
                  <div key={stage.key} className="z-10 flex flex-1 flex-col items-center gap-3">
                    <div
                      className={`flex h-10 w-10 items-center justify-center rounded-full border-2 transition-all duration-300 ${
                        reached
                          ? 'border-brand-blue bg-brand-blue shadow-brand-blue/30 text-white shadow-md'
                          : 'border-gray-200 bg-white text-gray-300'
                      } ${isActive && order.status === 'delivered' ? 'border-green-500 bg-green-500 shadow-green-500/30' : ''}`}
                    >
                      {reached ? (
                        <CheckIcon />
                      ) : (
                        <span className="text-[12px] font-bold">{i + 1}</span>
                      )}
                    </div>
                    <span
                      className={`text-center text-[12px] font-bold uppercase leading-tight tracking-wide ${
                        reached ? 'text-brand-blue' : 'text-gray-300'
                      } ${isActive && order.status === 'delivered' ? 'text-green-600' : ''}`}
                    >
                      {stage.label}
                    </span>
                    {reached && stageDate(stage.key, order) && (
                      <span className="text-center text-[12px] font-medium leading-tight text-gray-500">
                        {formatDate(stageDate(stage.key, order))}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Mobile: vertical timeline */}
            <div className="flex flex-col gap-0 sm:hidden">
              {stages.map((stage, i) => {
                const reached = i <= activeStageIndex;
                const isLast = i === stages.length - 1;
                const lineActive = i < activeStageIndex;
                return (
                  <div key={stage.key} className="flex items-start gap-4">
                    <div className="flex flex-col items-center">
                      <div
                        className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full border-2 transition-all duration-300 ${
                          reached
                            ? 'border-brand-blue bg-brand-blue shadow-brand-blue/20 text-white shadow-md'
                            : 'border-gray-200 bg-white text-gray-300'
                        } ${order.status === 'delivered' && reached ? 'border-green-500 bg-green-500 shadow-green-500/20' : ''}`}
                      >
                        {reached ? (
                          <CheckIcon />
                        ) : (
                          <span className="text-[12px] font-bold">{i + 1}</span>
                        )}
                      </div>
                      {!isLast && (
                        <div
                          className={`mt-1 h-8 w-[3px] rounded-full ${lineActive ? 'bg-brand-blue' : 'bg-gray-200'}`}
                        />
                      )}
                    </div>
                    <div className={`pb-6 pt-2 ${isLast ? 'pb-0' : ''}`}>
                      <span
                        className={`text-[13px] font-bold uppercase tracking-wide ${
                          reached ? 'text-brand-blue' : 'text-gray-300'
                        } ${order.status === 'delivered' && reached ? 'text-green-600' : ''}`}
                      >
                        {stage.label}
                      </span>
                      {reached && stageDate(stage.key, order) && (
                        <span className="mt-0.5 block text-[12px] font-medium text-gray-500">
                          {formatDate(stageDate(stage.key, order))}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Estimated delivery note: only where it can apply. */}
            {order.home_delivery && countyKey(shippingAddr?.county) === 'nairobi' && (
              <div className="mt-8 flex items-center gap-3 rounded-2xl border border-blue-100 bg-blue-50 px-5 py-4">
                <TruckIcon />
                <p className="text-brand-blue text-[13px] font-medium">
                  Delivery within <strong>2-3 business days</strong> within Nairobi
                </p>
              </div>
            )}
          </div>
        )}

        {/* Two-column: Items + Shipping */}
        <div className="flex flex-col gap-8 lg:flex-row">
          {/* Order Items */}
          <div className="flex-[2] overflow-hidden rounded-[24px] border border-gray-100 bg-white shadow-sm sm:rounded-[32px]">
            <div className="border-b border-gray-100 bg-[#fafbfc] p-6 sm:p-8">
              <h2 className="text-[14px] font-bold uppercase tracking-wide text-[#1a1a1a]">
                Order Items
              </h2>
            </div>
            <div>
              {orderItems.length === 0 ? (
                <div className="p-10 text-center text-[13px] text-gray-400">No items found.</div>
              ) : (
                // A list, not a table: on a phone the Qty column is hidden,
                // and a table's spanning "Order Total" row still gave that
                // hidden column width, which pushed both prices off screen.
                <div>
                  <div className="hidden grid-cols-[1fr_80px_150px] gap-x-3 border-b border-gray-100 px-6 py-4 text-[12px] font-bold uppercase tracking-widest text-gray-500 sm:grid">
                    <span>Product</span>
                    <span className="text-center">Qty</span>
                    <span className="text-right">Price</span>
                  </div>
                  <ul>
                    {orderItems.map((item) => (
                      <li
                        key={item.id}
                        className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 border-b border-gray-50 px-4 py-5 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_80px_150px] sm:items-center sm:px-6"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          {item.product?.images?.[0] && (
                            <div className="relative h-12 w-12 flex-shrink-0 overflow-hidden rounded-xl border border-gray-100 bg-[#f8f9fa]">
                              <Image
                                src={getProductImageUrl(item.product, undefined, '200')}
                                alt={item.product?.name ?? 'Product'}
                                fill
                                sizes="48px"
                                className="object-cover"
                              />
                            </div>
                          )}
                          <span className="min-w-0 text-[14px] font-bold leading-snug text-[#1a1a1a]">
                            {item.product?.name ?? '—'}
                            {item.lens && (
                              <span className="mt-0.5 block text-[12px] font-normal text-gray-500">
                                {describeLens(item.lens)}
                              </span>
                            )}
                            <span className="mt-0.5 block text-[12px] font-medium text-gray-500 sm:hidden">
                              Qty {item.quantity}
                            </span>
                          </span>
                        </div>
                        <span className="hidden text-center sm:block">
                          <span className="text-brand-blue inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#f4f6f8] text-[13px] font-black">
                            {item.quantity}
                          </span>
                        </span>
                        <span className="whitespace-nowrap text-right text-[15px] font-black text-[#1a1a1a]">
                          {kes(Number(item.unit_price_kes) * item.quantity, { precise: true })}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="flex items-baseline justify-between gap-3 border-t-2 border-gray-100 px-4 py-5 sm:px-6">
                    <span className="text-[12px] font-bold uppercase tracking-widest text-gray-500">
                      Order Total
                    </span>
                    <span className="whitespace-nowrap">
                      <span className="mr-1 text-[12px] font-bold uppercase text-gray-500">
                        KES
                      </span>
                      <span className="text-brand-blue text-[20px] font-black">
                        {formatKesNumber(order.total_kes)}
                      </span>
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Shipping Address */}
          {shippingAddr && (
            <div className="flex-1 rounded-[24px] border border-gray-100 bg-white p-6 shadow-sm sm:rounded-[32px] sm:p-8 lg:self-start">
              <div className="mb-6 flex items-center gap-2 border-b border-gray-100 pb-5">
                <LocationIcon />
                <h2 className="text-[14px] font-bold uppercase tracking-wide text-[#1a1a1a]">
                  Shipping Address
                </h2>
              </div>
              <div className="space-y-2">
                {shippingAddr.name && (
                  <p className="text-[15px] font-black text-[#1a1a1a]">{shippingAddr.name}</p>
                )}
                {shippingAddr.address && (
                  <p className="text-[14px] font-medium text-gray-600">{shippingAddr.address}</p>
                )}
                {(shippingAddr.city || shippingAddr.county) && (
                  <p className="text-[14px] font-medium text-gray-600">
                    {placeLine(shippingAddr.city, shippingAddr.county)}
                  </p>
                )}
                {order.delivery_note && (
                  <p className="text-brand-blue text-[14px] font-bold">{order.delivery_note}</p>
                )}
                {shippingAddr.phone && (
                  <p className="mt-4 border-t border-gray-100 pt-4 text-[13px] text-gray-400">
                    {shippingAddr.phone}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer CTA */}
        <div className="mt-8 text-center">
          <Link
            href="/shop"
            className="bg-brand-blue shadow-brand-blue/20 inline-flex items-center gap-2 rounded-full px-8 py-4 text-[14px] font-bold text-white shadow-lg transition-colors hover:bg-[#1e2461]"
          >
            Continue Shopping
          </Link>
        </div>
      </div>
    </div>
  );
}
