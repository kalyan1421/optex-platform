'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { kes } from '@/lib/money';
import { describeLens } from '@/lib/lenses';
import { useAuth } from '@/context/AuthContext';
import { BUSINESS } from '@/lib/business';
import { paymentState } from '@/lib/payments';
import { describeOrderDelivery, placeLine } from '@/lib/delivery';
import { customerErrorMessage } from '@/lib/errors';

const METHOD = { mpesa: 'M-Pesa', pesapal: 'Pesapal (card/mobile)', cod: 'Cash on delivery' };
const STATE_LABEL = {
  paid: 'Paid',
  cod: 'To be paid on delivery',
  pending: 'Awaiting payment',
  failed: 'Payment failed',
  expired: 'Payment window expired',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

function formatDateTime(iso) {
  return new Date(iso).toLocaleString('en-KE', {
    timeZone: 'Africa/Nairobi',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Printable order receipt. Plain HTML + print CSS (the site chrome is hidden
 * by the `@media print` rules in globals.css), so "Print → Save as PDF" gives
 * the customer a clean copy. Figures come straight from the order; VAT is the
 * 16% line the cart and `place_order` add on top of the discounted subtotal.
 */
export default function ReceiptPage() {
  const { id } = useParams();
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null); // { text, missing }
  const [loadRun, setLoadRun] = useState(0);

  useEffect(() => {
    if (authLoading || !userId) return undefined;
    let cancelled = false;
    api.orders
      .get(id)
      .then((detail) => !cancelled && setOrder(detail))
      .catch((err) => {
        if (cancelled) return;
        const missing = err?.status === 404;
        setError({
          missing,
          text: missing
            ? 'We could not find this order. The link may be incomplete or out of date.'
            : customerErrorMessage(err, 'We could not load this receipt.'),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [authLoading, userId, id, loadRun]);

  if (error) {
    return (
      <div key="error" role="alert" className="mx-auto max-w-2xl px-4 pb-16 pt-16 text-center">
        <p className="text-[15px] text-gray-700">{error.text}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {!error.missing && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setLoadRun((n) => n + 1);
              }}
              className="bg-brand-blue rounded-full px-6 py-3 text-[14px] font-bold text-white"
            >
              Try again
            </button>
          )}
          <Link
            href="/orders"
            className="border-brand-blue text-brand-blue rounded-full border px-6 py-3 text-[14px] font-bold"
          >
            View my orders
          </Link>
        </div>
      </div>
    );
  }
  if (!order) {
    return (
      <p className="mx-auto max-w-2xl px-4 pt-16 text-center text-gray-500">Loading receipt…</p>
    );
  }

  const state = paymentState(order);
  const stateLabel =
    state === 'cod' && order.delivery?.option === 'pickup'
      ? 'To be paid at the branch'
      : (STATE_LABEL[state] ?? state);
  const shipping = order.shipping ?? {};
  const reference = order.paymentReference ?? order.mpesaReceipt ?? null;
  const money = (n) => kes(Number(n ?? 0), { precise: true });

  return (
    <div className="bg-[#f4f6f8] px-4 pb-16 pt-8 print:bg-white print:p-0">
      <div className="mx-auto mb-4 flex max-w-2xl justify-between print:hidden">
        <Link
          href={`/order-confirmation/${order.id}`}
          className="text-brand-blue text-sm font-bold underline"
        >
          ← Back to order
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="bg-brand-blue rounded-full px-5 py-2 text-sm font-bold text-white"
        >
          Print / Save as PDF
        </button>
      </div>

      <article
        className="mx-auto max-w-2xl rounded-[16px] border border-gray-200 bg-white p-5 text-[14px] text-gray-800 sm:p-8 sm:text-[13px] print:max-w-none print:rounded-none print:border-0 print:p-0"
        data-testid="order-receipt"
      >
        <header className="mb-6 flex flex-col gap-4 border-b border-gray-200 pb-4 sm:flex-row sm:items-start sm:justify-between print:flex-row print:items-start print:justify-between">
          <div>
            <p className="text-brand-blue text-[20px] font-black">{BUSINESS.name}</p>
            <p>{BUSINESS.address}</p>
            <p>
              {BUSINESS.phone} · {BUSINESS.email}
            </p>
          </div>
          <div className="sm:text-right print:text-right">
            <h1 className="text-[16px] font-black uppercase tracking-wide">Receipt</h1>
            <p className="whitespace-nowrap">Order {order.orderNumber}</p>
            <p>{formatDateTime(order.createdAt)}</p>
          </div>
        </header>

        <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 print:grid-cols-2">
          <div>
            <p className="mb-1 text-[12px] font-bold uppercase tracking-widest text-gray-500">
              Customer
            </p>
            {shipping.name ? <p className="font-semibold">{shipping.name}</p> : null}
            {shipping.phone ? <p>{shipping.phone}</p> : null}
            {shipping.address ? <p>{shipping.address}</p> : null}
            {shipping.city || shipping.county ? (
              <p>{placeLine(shipping.city, shipping.county)}</p>
            ) : null}
            {/* SPEC-12 F: pickup station or same-day choice. */}
            {describeOrderDelivery(order.delivery) ? (
              <p className="mt-1 font-semibold">{describeOrderDelivery(order.delivery)}</p>
            ) : null}
          </div>
          <div>
            <p className="mb-1 text-[12px] font-bold uppercase tracking-widest text-gray-500">
              Payment
            </p>
            <p>{METHOD[order.paymentMethod] ?? order.paymentMethod ?? '—'}</p>
            <p className="font-semibold">{stateLabel}</p>
            {reference ? <p>Ref: {reference}</p> : null}
          </div>
        </section>

        {/* On a phone the four-column table broke the order number and prices
            across lines (phone audit R16): each item is its name over
            "quantity × unit price" and the amount. Print keeps the table. */}
        <ul className="mb-6 border-t border-gray-300 sm:hidden print:hidden">
          {(order.items ?? []).map((item) => (
            <li key={item.id} className="border-b border-gray-100 py-3">
              <p className="font-semibold">{item.product?.name ?? 'Item'}</p>
              {item.lens && <p className="text-[12px] text-gray-500">{describeLens(item.lens)}</p>}
              <p className="mt-1 flex justify-between gap-3">
                <span className="text-gray-600">
                  {item.quantity} × {money(item.unitPriceKes)}
                </span>
                <span className="whitespace-nowrap font-semibold">
                  {money(Number(item.unitPriceKes) * item.quantity)}
                </span>
              </p>
            </li>
          ))}
        </ul>

        <table className="mb-6 hidden w-full border-collapse sm:table print:table">
          <thead>
            <tr className="border-b border-gray-300 text-left text-[12px] uppercase tracking-wider text-gray-500">
              <th className="py-2">Item</th>
              <th className="py-2 text-right">Qty</th>
              <th className="py-2 text-right">Unit price</th>
              <th className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {(order.items ?? []).map((item) => (
              <tr key={item.id} className="border-b border-gray-100">
                <td className="py-2">
                  {item.product?.name ?? 'Item'}
                  {item.lens && (
                    <div className="text-[12px] text-gray-500">{describeLens(item.lens)}</div>
                  )}
                </td>
                <td className="py-2 text-right">{item.quantity}</td>
                <td className="py-2 text-right">{money(item.unitPriceKes)}</td>
                <td className="py-2 text-right">
                  {money(Number(item.unitPriceKes) * item.quantity)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="ml-auto w-full space-y-1 sm:max-w-xs">
          <Row label="Subtotal" value={money(order.subtotalKes)} />
          {Number(order.discountKes) > 0 ? (
            <Row
              label={`Discount${order.promoCode ? ` (${order.promoCode})` : ''}`}
              value={`- ${money(order.discountKes)}`}
            />
          ) : null}
          <Row label="VAT (16%)" value={money(order.vatKes)} />
          <Row
            label="Delivery"
            value={Number(order.shippingKes) > 0 ? money(order.shippingKes) : 'Free'}
          />
          <div className="flex justify-between border-t border-gray-300 pt-2 text-[15px] font-black">
            <dt>Total (KES)</dt>
            <dd>{money(order.totalKes)}</dd>
          </div>
        </dl>

        <p className="mt-8 text-[12px] text-gray-500">
          All amounts in Kenyan Shillings (KES). Thank you for shopping with {BUSINESS.name}.
        </p>
      </article>
    </div>
  );
}

function Row({ label, value }) {
  return (
    <div className="flex justify-between">
      <dt className="text-gray-600">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
