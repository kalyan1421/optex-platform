import { randomBytes, randomUUID } from 'node:crypto';
import type { StkPushResponse, StkQueryResponse } from './mpesa.service';
import type { PesapalSubmitResponse, PesapalTransactionStatus } from './pesapal.service';

/**
 * C3 — `PAYMENTS_MODE=mock`: both payment rails simulated, with no provider
 * account, no credentials and no network call.
 *
 * Only the provider CALLS are faked. Everything around them runs for real: the
 * attempt claim, the pending `mpesa_transactions` / `pesapal_transactions` row,
 * ownership checks, and — on success — the very same `creditOrder` path a real
 * payment takes. That is the point: the demo exercises the production flow.
 *
 * STATELESS. Nothing is kept in memory; every outcome is derived from the
 * pending row (payer phone and `received_at`), so a mock payment resolves the
 * same way on any replica and across a restart.
 *
 * M-Pesa outcome by the payer number's LAST THREE DIGITS:
 *   `000` → fails, ResultCode 1032 ("Request cancelled by user");
 *   `111` → never completes (stays pending — exercises the timeout UI);
 *   other → succeeds once {@link MOCK_MPESA_SETTLE_MS} has passed since the push,
 *           realised lazily by `mpesa/query` or the polling cron.
 *
 * Pesapal: `initiate` hands back a redirect to the storefront's test payment
 * screen (C9). It is settled only by that screen's explicit choice; until then
 * a status query reports it pending.
 *
 * Either rail can also be settled explicitly from the test screen through
 * `POST /payments/mock/complete` (`PaymentsService.mockComplete`).
 *
 * SAFETY: a mock id is only ever resolved while mock mode is ON. If the mode is
 * switched off with mock rows still pending, they stay pending forever — they
 * are never sent to a real provider and never credit an order.
 */

/** Prefix of every mock CheckoutRequestID. Matches Daraja's id charset. */
export const MOCK_MPESA_ID_PREFIX = 'ws_MOCK_';
/** Prefix of every mock Pesapal OrderTrackingId. */
export const MOCK_PESAPAL_ID_PREFIX = 'MOCK-';
/** How long a mock STK push "waits for the PIN" before it reports success. */
export const MOCK_MPESA_SETTLE_MS = 8_000;

export function isMockMpesaId(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith(MOCK_MPESA_ID_PREFIX);
}

export function isMockPesapalId(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith(MOCK_PESAPAL_ID_PREFIX);
}

/** A receipt like `MOCK3F9A0C1B` — unmistakably not a Safaricom receipt. */
export function mockReceipt(): string {
  return `MOCK${randomBytes(4).toString('hex').toUpperCase()}`;
}

export function mockStkPushResponse(): StkPushResponse {
  const checkoutRequestId = `${MOCK_MPESA_ID_PREFIX}${randomUUID()}`;
  return {
    MerchantRequestID: `mock-${randomUUID()}`,
    CheckoutRequestID: checkoutRequestId,
    ResponseCode: '0',
    ResponseDescription: 'Success. Request accepted for processing',
    CustomerMessage:
      '[TEST MODE] No real M-Pesa prompt was sent and no money is charged. ' +
      'This payment confirms automatically in a few seconds.',
  };
}

/** What Daraja's STK query would say about a mock push, given its pending row. */
export function mockStkQuery(
  tx: { mpesa_ref: string; customer_phone: string | null; received_at: string; raw?: unknown },
  now: number = Date.now(),
): StkQueryResponse {
  const raw = (tx.raw ?? {}) as { CheckoutRequestID?: unknown };
  const checkoutRequestId =
    typeof raw.CheckoutRequestID === 'string' ? raw.CheckoutRequestID : tx.mpesa_ref;
  const base = {
    ResponseCode: '0',
    ResponseDescription: 'The service request has been accepted successfully',
    MerchantRequestID: 'mock',
    CheckoutRequestID: checkoutRequestId,
  };
  const digits = (tx.customer_phone ?? '').replace(/\D/g, '');
  const suffix = digits.slice(-3);

  if (suffix === '000') {
    return { ...base, ResultCode: '1032', ResultDesc: '[TEST MODE] Request cancelled by user' };
  }
  // `111` never settles; anything else settles after the simulated PIN entry.
  // Pending is Daraja's own shape: no ResultCode at all.
  const startedAt = Date.parse(tx.received_at);
  const settled = Number.isFinite(startedAt) && now - startedAt >= MOCK_MPESA_SETTLE_MS;
  if (suffix === '111' || !settled) return base;

  return {
    ...base,
    ResultCode: '0',
    ResultDesc: '[TEST MODE] The service request is processed successfully.',
  };
}

/**
 * A mock Pesapal session whose "hosted page" is the storefront's TEST payment
 * screen (C9). The screen calls `POST /payments/mock/complete`, then sends the
 * browser on to `/payment/pesapal/return?OrderTrackingId=…` exactly as Pesapal
 * would, so the mobile webview's return-URL detection still fires.
 */
export function mockPesapalSubmit(
  webAppUrl: string,
  order: { id: string; order_number: string },
): PesapalSubmitResponse {
  const trackingId = `${MOCK_PESAPAL_ID_PREFIX}${randomUUID()}`;
  const base = webAppUrl.replace(/\/+$/, '');
  const qs = new URLSearchParams({ orderId: order.id, method: 'pesapal', ref: trackingId });
  return {
    order_tracking_id: trackingId,
    merchant_reference: order.order_number,
    redirect_url: `${base}/payment/test?${qs.toString()}`,
    status: '200',
  };
}

/** The provider status the test screen's "Simulate success" applies: COMPLETED, for exactly the amount opened. */
export function mockPesapalStatus(tx: {
  amount_kes: number | null;
  pesapal_order_id: string;
}): PesapalTransactionStatus {
  return {
    payment_method: 'Mock card',
    amount: tx.amount_kes === null ? undefined : Number(tx.amount_kes),
    currency: 'KES',
    payment_status_description: 'Completed',
    status_code: 1,
    confirmation_code: mockReceipt(),
    merchant_reference: undefined,
    message: '[TEST MODE] Simulated payment',
  };
}
