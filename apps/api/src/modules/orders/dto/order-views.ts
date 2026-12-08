import type { LensSelectionView } from '../../lenses/lens-pricing';
import type { OrderSummaryLineView } from '../order-thumbnail';

/**
 * Response shapes returned by the orders module. These are plain interfaces
 * (mirroring the cart module's `CartView` convention) rather than class-based
 * DTOs — they are output only and never validated. camelCase is used at the API
 * boundary while the DB stays snake_case.
 */

/** A single line on an order, joined to a lightweight product summary. */
export interface OrderItemView {
  id: string;
  productId: string;
  quantity: number;
  /** Unit price paid: frame + lens (since 0059). */
  unitPriceKes: number;
  lineTotalKes: number;
  /** Free-form configuration (the reserved `lens` key removed). */
  lensOption: unknown | null;
  /** Priced lens snapshot frozen at checkout; null for a frame as sold. */
  lens: LensSelectionView | null;
  /** Lens part of `unitPriceKes` (frame = unitPriceKes − lensPriceKes). */
  lensPriceKes: number;
  product: {
    id: string;
    slug: string;
    name: string;
    brand: string | null;
    image: string | null;
  } | null;
}

/** Compact order summary used in list endpoints (`GET /orders`). */
export interface OrderSummaryView {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string | null;
  totalKes: number;
  discountKes: number;
  /**
   * Wave 4: total of manual refunds recorded against the order (0091), KES.
   * 0 when none. Customers see "Refunded KES X" when it is above 0.
   */
  refundedKes: number;
  itemCount: number;
  createdAt: string;
  /**
   * C5: when this unpaid order will be cancelled automatically (ISO-8601).
   * Only set while `status === 'pending_payment'`; `null` otherwise.
   */
  expiresAt: string | null;
  /**
   * Customer list only (`GET /orders`): the first line's first product image
   * as a RAW stored path (resolve it like `product.images`), or null.
   */
  image?: string | null;
  /**
   * Customer list only (`GET /orders`): each line's name, quantity and the
   * lens choice + lens price frozen at checkout.
   */
  lines?: OrderSummaryLineView[];
}

/** Full order detail (`GET /orders/:id`), including line items + money breakdown. */
export interface OrderDetailView extends OrderSummaryView {
  subtotalKes: number;
  vatKes: number;
  shippingKes: number;
  promoCode: string | null;
  shipping: unknown | null;
  notes: string | null;
  /**
   * Proof of payment once paid, else null: the M-Pesa receipt, the Pesapal
   * confirmation code, `COD-<order_number>` once cash is collected, or
   * `MOCK…` in test mode.
   */
  paymentReference: string | null;
  /** SPEC-12 F: delivery option, zone, pickup station and same-day choice. */
  delivery: OrderDeliveryView;
  items: OrderItemView[];
}

/** SPEC-12 F: how an order is fulfilled (migrations 0106–0107). */
export interface OrderDeliveryView {
  /** `delivery` = home delivery, `pickup` = branch pickup, `station` = courier pickup station. */
  option: 'delivery' | 'pickup' | 'station';
  /** The zone whose fee priced the order; null for the flat fee or branch pickup. */
  zone: { id: string; name: string } | null;
  pickupStation: { id: string; name: string; address: string; provider: string } | null;
  sameDay: boolean;
}

/** Admin list row: an order summary plus the customer's contact details. */
export interface AdminOrderSummaryView extends OrderSummaryView {
  customer: {
    id: string | null;
    email: string | null;
    fullName: string | null;
    phone: string | null;
  } | null;
}

/** One side of a matched M-Pesa/Pesapal payment. */
export interface OrderPaymentTransactionView {
  reference: string;
  amountKes: number;
  /** Payer phone, when the provider supplied one (M-Pesa only). */
  phone: string | null;
  status: string;
  receivedAt: string;
}

/**
 * Admin order detail (`GET /admin/orders/:id`): `OrderDetailView` plus the
 * fulfilment branch (often not yet set — checkout doesn't assign one today)
 * and the matched payment transaction, when one exists.
 */
export interface AdminOrderDetailView extends OrderDetailView {
  branch: { id: string; name: string } | null;
  mpesaTransaction: OrderPaymentTransactionView | null;
  pesapalTransaction: OrderPaymentTransactionView | null;
  /** The prescription uploaded for this order (most recent), when there is one. */
  prescription: AdminOrderPrescriptionView | null;
  /** Wave 4: manual refunds recorded against the order, oldest first. */
  refunds: AdminOrderRefundView[];
  /** SPEC-12 A: every status the order entered, oldest first, with who moved it. */
  statusHistory: AdminOrderStatusHistoryView[];
}

/** SPEC-12 A: one `order_status_history` row for the admin order page. */
export interface AdminOrderStatusHistoryView {
  id: string;
  /** null for the order's first status (set at checkout). */
  fromStatus: string | null;
  status: string;
  at: string;
  actorType: 'customer' | 'staff' | 'system';
  /** Auth user id of the customer or staff member; null for system. */
  actorId: string | null;
  /** Staff member's name from the staff directory, when the actor is staff. */
  actorName: string | null;
  note: string | null;
}

/** One manual refund (0091). Optex does not refund automatically. */
export interface AdminOrderRefundView {
  id: string;
  amountKes: number;
  method: string;
  reference: string | null;
  note: string | null;
  refundedAt: string;
  recordedByRole: string | null;
  createdAt: string;
}

/**
 * The prescription linked to an order, for the admin order page. `fileName` is
 * the stored object's basename (no signed URL — fetch that through the
 * prescriptions admin routes). `notes` is always `null` today: the
 * `prescriptions` table has no notes column; it is in the shape so the admin
 * UI need not change when one is added.
 */
export interface AdminOrderPrescriptionView {
  id: string;
  status: string;
  createdAt: string;
  fileName: string | null;
  notes: string | null;
}

/** Paginated envelope shared by the customer and admin list endpoints. */
export interface PaginatedOrders<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/**
 * Outcome of a checkout. The `payment` block tells the client what to do next:
 * COD orders are accepted immediately (collect on delivery); mpesa/pesapal
 * orders require a follow-up call to the (separate) Payments module to initiate
 * the STK push / redirect, keyed by `orderId`.
 */
export interface PaymentInstruction {
  method: string;
  requiresPayment: boolean;
  status: 'confirmed' | 'pending_payment';
  orderId: string;
  amountKes: number;
  /** Human-readable next step for the client. */
  message: string;
}

/** Full response from `POST /checkout`. */
export interface CheckoutResultView {
  order: OrderDetailView;
  payment: PaymentInstruction;
}

/** One stage in the order tracking timeline (`GET /orders/:id/tracking`). */
export interface TrackingStageView {
  key: 'received' | 'processing' | 'dispatched' | 'delivered';
  label: string;
  /** true once the order has reached (or passed) this stage. */
  completed: boolean;
  /** true if this is the order's current stage. */
  current: boolean;
  /**
   * SPEC-12 A: when the order first reached this stage, from
   * `order_status_history`. null for a stage not reached yet, and for one the
   * order skipped — never an invented date.
   */
  at: string | null;
}

/** SPEC-12 A: one status the order entered (`GET /orders/:id/tracking`). */
export interface OrderStatusHistoryEntryView {
  status: string;
  at: string;
}

/** Tracking timeline for an order (`GET /orders/:id/tracking`). */
export interface OrderTrackingView {
  orderId: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  cancelled: boolean;
  stages: TrackingStageView[];
  /** SPEC-12 A: every status the order entered, oldest first. */
  history: OrderStatusHistoryEntryView[];
}
