/**
 * Response shapes returned by the PAYMENTS module. Plain interfaces (output
 * only, never validated), mirroring the orders module's `*View` convention.
 * camelCase at the API boundary; snake_case stays in the DB.
 */

/** Result of initiating an M-Pesa STK push. */
export interface MpesaStkPushResult {
  checkoutRequestId: string;
  merchantRequestId: string | null;
  message: string;
}

/** Resolved status of an M-Pesa STK push (from a query or stored transaction). */
export interface MpesaStatusView {
  checkoutRequestId: string;
  resultCode: number | null;
  resultDesc: string | null;
  /** Local transaction status (pending | matched | failed | reversed). */
  status: string;
  orderId: string | null;
  paid: boolean;
}

/** Result of initiating a Pesapal payment. */
export interface PesapalInitiateResult {
  orderTrackingId: string;
  redirectUrl: string;
  message: string;
}

/** Resolved Pesapal transaction status. */
export interface PesapalStatusView {
  orderTrackingId: string;
  paymentStatusDescription: string | null;
  statusCode: number | null;
  /** Local transaction status (pending | matched | failed | reversed). */
  status: string;
  orderId: string | null;
  paid: boolean;
}

/** A unified payment-transaction row for the admin list. */
export interface AdminPaymentView {
  id: string;
  provider: 'mpesa' | 'pesapal';
  /** Provider reference: M-Pesa receipt / CheckoutRequestID, or Pesapal tracking id. */
  reference: string;
  amountKes: number | null;
  status: string;
  orderId: string | null;
  orderNumber: string | null;
  customerPhone: string | null;
  method: string | null;
  receivedAt: string;
}

/** Generic paginated envelope (matches the orders module's shape). */
export interface PaginatedPayments<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

/** Result of an admin reconcile action. */
export interface ReconcileResult {
  provider: 'mpesa' | 'pesapal';
  transactionId: string;
  previousStatus: string;
  status: string;
  orderId: string | null;
  orderMarkedPaid: boolean;
  changed: boolean;
  detail: string;
}

/** C2: `GET /payments/config` (public). */
export interface PaymentsConfigView {
  mode: 'mock' | 'sandbox' | 'live';
  methods: ('cod' | 'mpesa' | 'pesapal')[];
  /** Whether customers may enter promo codes (`PROMO_CODES_ENABLED`, default false). */
  promoCodes: boolean;
}

/** One provider transaction in the "needs attention" list. */
export interface AttentionTransactionView {
  id: string;
  provider: 'mpesa' | 'pesapal';
  reference: string | null;
  amountKes: number | null;
  orderId: string | null;
  orderNumber: string | null;
  receivedAt: string;
}

/** `GET /admin/payments/attention`. */
export interface PaymentsNeedingAttentionView {
  paidAndCancelled: {
    orderId: string;
    orderNumber: string;
    totalKes: number;
    paymentMethod: string | null;
    updatedAt: string | null;
  }[];
  /** C5: confirmed payments for orders that had already expired / been cancelled. */
  latePayments: (AttentionTransactionView & { orderStatus: string | null })[];
  reversed: AttentionTransactionView[];
}

/** C6: `POST /admin/payments/attention/resolve`. */
export interface ResolveAttentionResult {
  id: string;
  orderId: string | null;
  transactionId: string | null;
  outcome: 'refunded_manually' | 'no_action';
  resolvedAt: string;
}

/** C9: `POST /payments/mock/complete`. */
export interface MockCompleteResult {
  reference: string;
  provider: 'mpesa' | 'pesapal';
  orderId: string | null;
  orderNumber: string | null;
  status: string;
  paid: boolean;
}
