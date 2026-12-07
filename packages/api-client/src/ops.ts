/**
 * Wave 4 ops & finance: manual refund records, purchase orders and the weekly
 * report digest setting. `api.ops.*`.
 *
 * Stable error codes (`ApiError.code`): ORDER_NOT_REFUNDABLE (409),
 * REFUND_EXCEEDS_BALANCE, INVALID_REFUND_AMOUNT, INVALID_REFUND_DATE (400),
 * PO_INVALID_STATE (409), PO_SUPPLIER_MISMATCH (400, on GRN create).
 */
import type { PaginatedList } from './admin-ops';

export type RefundMethod = 'mpesa' | 'bank' | 'cash';

export interface RecordRefundInput {
  amountKes: number;
  method: RefundMethod;
  reference?: string;
  note?: string;
  /** ISO-8601; defaults to now. Not in the future. */
  refundedAt?: string;
}

export interface OrderRefund {
  id: string;
  orderId: string;
  orderNumber: string | null;
  amountKes: number;
  method: RefundMethod;
  reference: string | null;
  note: string | null;
  refundedAt: string;
  recordedByRole: string | null;
  createdAt: string;
}

export interface RecordRefundResult {
  refund: OrderRefund;
  order: {
    id: string;
    totalKes: number;
    refundedKes: number;
    paymentStatus: 'refunded' | 'partially_refunded';
  };
}

export interface RefundsQuery {
  page?: number;
  pageSize?: number;
  /** Order number or refund reference. */
  search?: string;
  sortDir?: 'asc' | 'desc';
  method?: RefundMethod;
  /** YYYY-MM-DD (Nairobi), inclusive. */
  from?: string;
  to?: string;
}

export type PurchaseOrderStatus =
  | 'draft'
  | 'sent'
  | 'partially_received'
  | 'received'
  | 'cancelled';

export interface PurchaseOrderLineInput {
  productId: string;
  quantity: number;
  expectedUnitCostKes: number;
}

export interface CreatePurchaseOrderInput {
  supplierId: string;
  branchId?: string;
  /** YYYY-MM-DD */
  expectedAt?: string;
  notes?: string;
  lines: PurchaseOrderLineInput[];
}

export type UpdatePurchaseOrderInput = Partial<CreatePurchaseOrderInput>;

export interface PurchaseOrderLine {
  id: string;
  productId: string;
  productName: string | null;
  productSku: string | null;
  quantityOrdered: number;
  quantityReceived: number;
  expectedUnitCostKes: number;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName: string | null;
  branchId: string | null;
  branchName: string | null;
  status: PurchaseOrderStatus;
  expectedAt: string | null;
  notes: string | null;
  cancelReason: string | null;
  createdAt: string;
  sentAt: string | null;
  receivedAt: string | null;
  cancelledAt: string | null;
  expectedTotalKes: number;
  lines: PurchaseOrderLine[];
  grns: { id: string; grnNumber: string; status: 'draft' | 'posted'; postedAt: string | null }[];
}

export interface DigestSettings {
  weeklyDigestEnabled: boolean;
}

export interface OpsApi {
  refunds: {
    /** `POST /admin/orders/:id/refunds` — permission `payments.refund`. */
    record: (orderId: string, input: RecordRefundInput) => Promise<RecordRefundResult>;
    /** `GET /admin/payments/refunds` — permission `payments.read`. */
    list: (query?: RefundsQuery) => Promise<PaginatedList<OrderRefund>>;
    /** `GET /admin/payments/refunds/export` → CSV text. */
    exportCsv: (query?: RefundsQuery) => Promise<string>;
  };
  /** Permission `inventory.receive` on every route. */
  purchaseOrders: {
    list: (query?: {
      status?: PurchaseOrderStatus;
      supplierId?: string;
    }) => Promise<PurchaseOrder[]>;
    get: (id: string) => Promise<PurchaseOrder>;
    create: (input: CreatePurchaseOrderInput) => Promise<PurchaseOrder>;
    /** Draft only. */
    update: (id: string, input: UpdatePurchaseOrderInput) => Promise<PurchaseOrder>;
    /** draft → sent */
    send: (id: string) => Promise<PurchaseOrder>;
    /** draft | sent | partially_received → cancelled */
    cancel: (id: string, reason?: string) => Promise<PurchaseOrder>;
  };
  digest: {
    /** `GET /admin/reports/digest-settings` — `reports.read`. */
    get: () => Promise<DigestSettings>;
    /** `PUT /admin/reports/digest-settings` — `settings.write`. */
    update: (input: DigestSettings) => Promise<DigestSettings>;
  };
}

type OpsRequest = <T>(
  path: string,
  options?: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT';
    body?: unknown;
    query?: Record<string, string | number | undefined>;
    responseType?: 'json' | 'text';
  },
) => Promise<T>;

const enc = encodeURIComponent;

export function createOpsApi(request: OpsRequest): OpsApi {
  return {
    refunds: {
      record: (orderId, input) =>
        request<RecordRefundResult>(`/admin/orders/${enc(orderId)}/refunds`, {
          method: 'POST',
          body: input,
        }),
      list: (query) =>
        request<PaginatedList<OrderRefund>>('/admin/payments/refunds', {
          query: { ...query },
        }),
      exportCsv: (query) =>
        request<string>('/admin/payments/refunds/export', {
          query: { ...query },
          responseType: 'text',
        }),
    },
    purchaseOrders: {
      list: (query) => request<PurchaseOrder[]>('/admin/purchase-orders', { query: { ...query } }),
      get: (id) => request<PurchaseOrder>(`/admin/purchase-orders/${enc(id)}`),
      create: (input) =>
        request<PurchaseOrder>('/admin/purchase-orders', { method: 'POST', body: input }),
      update: (id, input) =>
        request<PurchaseOrder>(`/admin/purchase-orders/${enc(id)}`, {
          method: 'PATCH',
          body: input,
        }),
      send: (id) =>
        request<PurchaseOrder>(`/admin/purchase-orders/${enc(id)}/send`, { method: 'POST' }),
      cancel: (id, reason) =>
        request<PurchaseOrder>(`/admin/purchase-orders/${enc(id)}/cancel`, {
          method: 'POST',
          body: { reason },
        }),
    },
    digest: {
      get: () => request<DigestSettings>('/admin/reports/digest-settings'),
      update: (input) =>
        request<DigestSettings>('/admin/reports/digest-settings', { method: 'PUT', body: input }),
    },
  };
}
