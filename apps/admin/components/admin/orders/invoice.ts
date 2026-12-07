/**
 * Printable invoice / packing slip for one order.
 *
 * Opens a standalone HTML document in a new window and triggers the browser's
 * print dialog — no PDF library, no server round-trip. Every figure is the one
 * STORED on the order (subtotal, discount, VAT, shipping, total): this is a
 * reprint of what the customer was charged, never a recalculation.
 */

import type { AdminOrderDetail } from '@optex/api-client';
import { describeLensOption, lensLines, lensPrescriptionNote } from './lens';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function kes(n: number | null | undefined): string {
  const v = Number(n ?? 0);
  return `KES ${(Number.isFinite(v) ? v : 0).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

type Shipping = {
  name?: string;
  phone?: string;
  address?: string;
  city?: string;
  county?: string;
  postal?: string;
};

export type PrintKind = 'invoice' | 'packing-slip';

export function buildOrderPrintHtml(
  order: AdminOrderDetail,
  kind: PrintKind,
  customer: { name: string; phone: string | null; email: string | null },
): string {
  const ship = (order.shipping as Shipping | null) ?? {};
  const isInvoice = kind === 'invoice';
  const title = isInvoice ? 'Tax Invoice' : 'Packing Slip';
  const date = new Date(order.createdAt).toLocaleDateString('en-KE', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const address = [ship.address, ship.city, ship.county, ship.postal].filter(Boolean).join(', ');

  const rows = order.items
    .map((item) => {
      const lens = describeLensOption(item.lensOption);
      // Configurator lenses (0059): the unit price already includes them, so
      // the invoice breaks the unit down — frame, then each lens line.
      const lines = lensLines(item.lens);
      const rxNote = lensPrescriptionNote(item.lens);
      const framePrice = Number(item.unitPriceKes) - Number(item.lensPriceKes ?? 0);
      const lensHtml = lines.length
        ? `<div class="lens">${isInvoice ? `Frame ${kes(framePrice)}<br/>` : ''}${lines
            .map((l) => `${esc(l.label)}${isInvoice ? ` ${kes(l.priceKes)}` : ''}`)
            .join('<br/>')}${rxNote ? `<br/><em>${esc(rxNote)}</em>` : ''}</div>`
        : '';
      const name = `${esc(item.product?.name ?? 'Item')}${
        item.product?.brand ? ` <span class="muted">· ${esc(item.product.brand)}</span>` : ''
      }${lens ? `<div class="lens">Lens: ${esc(lens)}</div>` : ''}${lensHtml}`;
      return isInvoice
        ? `<tr><td>${name}</td><td class="num">${item.quantity}</td><td class="num">${kes(
            item.unitPriceKes,
          )}</td><td class="num">${kes(item.lineTotalKes)}</td></tr>`
        : `<tr><td>${name}</td><td class="num">${item.quantity}</td><td class="check">☐</td></tr>`;
    })
    .join('');

  const totals = isInvoice
    ? `<table class="totals">
        <tr><td>Subtotal</td><td class="num">${kes(order.subtotalKes)}</td></tr>
        ${
          Number(order.discountKes) > 0
            ? `<tr><td>Discount${order.promoCode ? ` (${esc(order.promoCode)})` : ''}</td><td class="num">−${kes(order.discountKes)}</td></tr>`
            : ''
        }
        <tr><td>VAT</td><td class="num">${kes(order.vatKes)}</td></tr>
        <tr><td>Delivery</td><td class="num">${kes(order.shippingKes)}</td></tr>
        <tr class="grand"><td>Total</td><td class="num">${kes(order.totalKes)}</td></tr>
        <tr><td>Payment</td><td class="num">${esc(order.paymentMethod ?? '—')} · ${esc(order.paymentStatus)}</td></tr>
      </table>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${esc(title)} ${esc(order.orderNumber)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Montserrat, Arial, Helvetica, sans-serif; color: #1A1A2E; margin: 32px; font-size: 13px; }
  h1 { font-size: 22px; margin: 0; color: #2E3192; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #2E3192; padding-bottom: 12px; margin-bottom: 16px; }
  .brand { font-weight: 700; font-size: 18px; }
  .muted { color: #6b7280; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; }
  .meta h3 { margin: 0 0 4px; font-size: 11px; text-transform: uppercase; color: #6b7280; letter-spacing: .04em; }
  table.items { width: 100%; border-collapse: collapse; }
  table.items th { text-align: left; font-size: 11px; text-transform: uppercase; color: #6b7280; border-bottom: 1px solid #d1d5db; padding: 6px 4px; }
  table.items td { border-bottom: 1px solid #eee; padding: 8px 4px; vertical-align: top; }
  .num { text-align: right; white-space: nowrap; }
  .check { text-align: center; font-size: 16px; }
  .lens { font-size: 11px; color: #4b5563; margin-top: 2px; }
  table.totals { margin-left: auto; margin-top: 12px; min-width: 260px; border-collapse: collapse; }
  table.totals td { padding: 4px; }
  table.totals tr.grand td { font-weight: 700; font-size: 15px; border-top: 2px solid #1A1A2E; }
  .foot { margin-top: 32px; font-size: 11px; color: #6b7280; }
  .toolbar { margin-bottom: 16px; }
  @media print {
    body { margin: 12mm; }
    .toolbar { display: none; }
    @page { size: A4; margin: 10mm; }
  }
</style>
</head>
<body>
  <div class="toolbar"><button onclick="window.print()">Print</button></div>
  <div class="head">
    <div>
      <div class="brand">Optex Opticians</div>
      <div class="muted">Kenya</div>
    </div>
    <div style="text-align:right">
      <h1>${esc(title)}</h1>
      <div>Order <strong>${esc(order.orderNumber)}</strong></div>
      <div class="muted">${esc(date)}</div>
    </div>
  </div>
  <div class="meta">
    <div>
      <h3>${isInvoice ? 'Bill to' : 'Ship to'}</h3>
      <div><strong>${esc(ship.name || customer.name)}</strong></div>
      <div>${esc(ship.phone || customer.phone || '')}</div>
      ${customer.email ? `<div>${esc(customer.email)}</div>` : ''}
      <div>${esc(address || '—')}</div>
    </div>
    <div>
      <h3>Fulfilling branch</h3>
      <div>${esc(order.branch?.name ?? 'Not yet assigned')}</div>
      <h3 style="margin-top:8px">Status</h3>
      <div>${esc(order.status.replace(/_/g, ' '))}</div>
    </div>
  </div>
  <table class="items">
    <thead>
      <tr>${
        isInvoice
          ? '<th>Item</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th>'
          : '<th>Item</th><th class="num">Qty</th><th class="check">Packed</th>'
      }</tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  ${totals}
  ${order.notes ? `<p class="foot"><strong>Notes:</strong> ${esc(order.notes)}</p>` : ''}
  <p class="foot">${
    isInvoice
      ? 'All amounts in Kenya Shillings. VAT shown as charged at checkout.'
      : 'Check every item against this slip before dispatch.'
  }</p>
</body>
</html>`;
}

/** Open the printable document in a new window and start printing. */
export function printOrder(
  order: AdminOrderDetail,
  kind: PrintKind,
  customer: { name: string; phone: string | null; email: string | null },
): boolean {
  const win = window.open('', '_blank', 'noopener=no,width=900,height=1000');
  if (!win) return false;
  win.document.open();
  win.document.write(buildOrderPrintHtml(order, kind, customer));
  win.document.close();
  win.focus();
  // Give the new document a tick to lay out before the print dialog snapshots it.
  setTimeout(() => win.print(), 250);
  return true;
}
