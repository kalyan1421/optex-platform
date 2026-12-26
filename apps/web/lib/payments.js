'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { customerErrorMessage } from '@/lib/errors';

/**
 * Client-side payment helpers shared by checkout, the order page, the Pesapal
 * return route and the test-payment screen.
 */

/** Methods the storefront knows how to offer, in the API's preferred order. */
const KNOWN_METHODS = ['cod', 'mpesa', 'pesapal'];
// `promoCodes` defaults to false: no promotions at launch, and an API that
// cannot be read must never make a promo box appear.
const DEFAULT_CONFIG = {
  mode: 'live',
  methods: ['mpesa', 'pesapal'],
  promoCodes: false,
  loaded: false,
  failed: false,
};

let configPromise = null;

/** `GET /payments/config`, fetched once per page load and shared. */
export function loadPaymentsConfig() {
  if (!configPromise) {
    configPromise = api.payments
      .config()
      .then((cfg) => ({
        mode: cfg?.mode ?? 'live',
        methods: (cfg?.methods ?? DEFAULT_CONFIG.methods).filter((m) => KNOWN_METHODS.includes(m)),
        promoCodes: cfg?.promoCodes === true,
        loaded: true,
        failed: false,
      }))
      .catch((err) => {
        // An API that predates C2 has no such route. Fall back to the methods
        // the storefront has always offered and no test banner — never a
        // banner claiming "test" over what might be live money.
        console.error('Could not load payment config:', err);
        configPromise = null;
        return { ...DEFAULT_CONFIG, loaded: true, failed: true };
      });
  }
  return configPromise;
}

/**
 * React hook around `loadPaymentsConfig`. `loaded` is false until it resolves.
 * `failed` means that these are the fallback methods, so one may be missing
 * (cash on delivery always is): say so and offer `reload`.
 */
export function usePaymentsConfig() {
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [run, setRun] = useState(0);
  useEffect(() => {
    let cancelled = false;
    loadPaymentsConfig().then((cfg) => {
      if (!cancelled) setConfig(cfg);
    });
    return () => {
      cancelled = true;
    };
  }, [run]);
  return { ...config, reload: () => setRun((n) => n + 1) };
}

/**
 * A customer-facing sentence for a failed payment/checkout call. Branches on
 * the stable `code` (contract C7), never on message text.
 */
export function paymentErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  switch (err?.code) {
    case 'ORDER_NOT_PAYABLE':
      return 'This order can no longer be paid — it has already been paid, cancelled or has expired. Check the order status below or place a new order.';
    case 'TOO_MANY_PENDING_ORDERS':
      return 'You already have 3 orders waiting for payment. Pay for or wait out one of them (unpaid orders are cancelled automatically) before placing another.';
    case 'TOO_MANY_OPEN_COD_ORDERS':
      return 'You already have cash-on-delivery orders on their way. Please wait for one to be delivered, or pay with M-Pesa or card.';
    case 'COD_LIMIT':
      return 'This order is above the cash-on-delivery limit. Please pay with M-Pesa or card instead.';
    case 'OPEN_ORDERS':
      return 'You have orders that are still awaiting payment, being prepared or on their way.';
    default:
      break;
  }
  // A 409 from the payment-attempt guard already explains where the live
  // attempt is and how long to wait, and passes through as a refusal.
  return customerErrorMessage(err, fallback);
}

/**
 * Derive what the customer should be told about an order's payment.
 * @returns {'paid'|'cod'|'pending'|'failed'|'expired'|'cancelled'|'refunded'}
 */
export function paymentState(order, now = Date.now()) {
  if (!order) return 'pending';
  const status = order.status;
  const pay = order.paymentStatus;
  if (pay === 'refunded') return 'refunded';
  // A partial refund leaves the order paid; the refunded amount is shown separately.
  if (pay === 'paid' || pay === 'partially_refunded') return 'paid';
  if (status === 'cancelled') return 'cancelled';
  if (order.paymentMethod === 'cod') return 'cod';
  if (status === 'pending_payment' && order.expiresAt && Date.parse(order.expiresAt) <= now) {
    return 'expired';
  }
  if (pay === 'failed') return 'failed';
  return 'pending';
}

/** True while the API would still accept a payment for this order. */
export function isPayable(order, now = Date.now()) {
  if (!order || order.paymentMethod === 'cod') return false;
  if (order.status !== 'pending_payment') return false;
  if (order.paymentStatus === 'paid') return false;
  return !order.expiresAt || Date.parse(order.expiresAt) > now;
}

/** "54:07" from milliseconds. */
export function formatCountdown(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Ticks once a second while `active`; returns Date.now(). */
export function useNow(active = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

/** URL of the C9 test-payment screen. */
export function testPaymentUrl({ orderId, method, reference }) {
  const sp = new URLSearchParams({ orderId, method, ref: reference });
  return `/payment/test?${sp.toString()}`;
}
