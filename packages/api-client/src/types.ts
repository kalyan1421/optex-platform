/**
 * Shared request + response types for the OPTEX NestJS API.
 *
 * These are hand-mirrored from the controllers and DTOs under
 * `apps/api/src/modules/*`. They are the TypeScript expression of the API
 * contract: the API serves what these describe, and `apps/web` / `apps/admin`
 * consume it. Keep this file in lock-step with the API DTOs.
 *
 * Conventions, taken from the API:
 * - The API boundary is camelCase for computed "view" payloads (cart, orders,
 *   payments, metrics) but snake_case for rows that mirror DB tables directly
 *   (products, categories, branches, prescriptions, reviews, appointments,
 *   promo codes/banners, me-profile). Both are reproduced faithfully here.
 * - Money is always in KES as a plain number (e.g. `priceKes`, `total_kes`).
 * - Timestamps are ISO-8601 strings.
 */

import type { AdminListQuery, CancellationReasonCode } from './admin-ops';

// ─────────────────────────────────────────────────────────────────────────────
// Shared envelopes
// ─────────────────────────────────────────────────────────────────────────────

/** Paginated envelope used by the catalog list/search endpoints. */
export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

/**
 * Error envelope produced by `apps/api/src/common/all-exceptions.filter.ts`.
 * `message` may be a string or an array of strings (class-validator errors).
 */
export interface ApiErrorBody {
  statusCode: number;
  code: string;
  error: string;
  message: string | string[];
  path: string;
  requestId?: string;
  timestamp: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Catalog — products + categories
// ─────────────────────────────────────────────────────────────────────────────

/** Allowed sort orders for `GET /products` (`ProductSort` enum). */
export type ProductSort = 'price_asc' | 'price_desc' | 'newest' | 'featured';

/**
 * A product row (`select('*')` on the `products` table). The API types this
 * loosely (`Record<string, unknown> & {...}`); the known columns are spelled
 * out here, with an index signature for forward-compatibility.
 */
export interface Product {
  id: string;
  sku: string;
  slug: string;
  name: string;
  category_id: string | null;
  brand: string | null;
  frame_material: string | null;
  frame_shape: string | null;
  gender: string | null;
  description: string | null;
  price_kes: number;
  images: string[];
  try_on_image_url: string | null;
  is_active: boolean;
  /** Homepage curation (migration 0041). */
  is_featured: boolean;
  is_trending: boolean;
  /** Position within a curated homepage section; ascending with NULLS LAST. NULL = unpositioned. */
  homepage_sort: number | null;
  /**
   * Mean of approved review ratings, one decimal, or null when there are none.
   *
   * Denormalised onto `products` and maintained by trigger (migration 0024) so
   * listings can show stars without a per-product round trip — audit F-11 was
   * that ratings appeared only on the PDP, and could not cheaply appear
   * anywhere else.
   */
  rating_avg: number | null;
  /** Number of approved reviews. Maintained alongside `rating_avg`. */
  rating_count: number;
  created_at: string;
  // SPEC-12 B
  /** Frame colour (migration 0099). */
  colour?: string | null;
  /** Resized copies per main image URL (migration 0099); see `ProductImageVariants`. */
  image_variants?: Record<string, Record<string, string>>;
  [key: string]: unknown;
}

/** A category row (`select('*')` on the `categories` table). */
export interface Category {
  id: string;
  slug: string;
  name: string;
  sort_order: number;
  [key: string]: unknown;
}

/** Query for `GET /products` — every filter is optional. */
/** `GET /products/admin/all`: the public filters plus `search` over name, SKU and brand. */
export interface AdminProductQuery extends ProductQuery {
  search?: string;
}

export interface ProductQuery {
  page?: number;
  limit?: number;
  category?: string;
  brand?: string;
  shape?: string;
  gender?: string;
  material?: string;
  minPrice?: number;
  maxPrice?: number;
  sort?: ProductSort;
  /**
   * Homepage curation (migration 0041). An OVERRIDE, not a filter: when no
   * product carries the flag the API returns the newest-first list rather
   * than an empty one, so an uncurated catalogue still fills the homepage.
   */
  featured?: boolean;
  trending?: boolean;
}

/** Query for `GET /products/search`. `q` is required. */
export interface ProductSearchQuery {
  q: string;
  page?: number;
  limit?: number;
}

/** Body for `POST /products` (admin). Mirrors `CreateProductDto`. */
export interface CreateProductInput {
  sku: string;
  slug: string;
  name: string;
  category_id: string;
  brand?: string;
  frame_material?: string;
  frame_shape?: string;
  gender?: string;
  description?: string;
  price_kes: number;
  images?: string[];
  try_on_image_url?: string;
  is_active?: boolean;
  is_featured?: boolean;
  is_trending?: boolean;
  homepage_sort?: number | null;
}

/** Body for `PATCH /products/:id` (admin). Mirrors `UpdateProductDto`. */
export type UpdateProductInput = Partial<CreateProductInput>;

/** Response of `DELETE /products/:id` (soft-delete). */
export interface ProductDeactivationResult {
  id: string;
  is_active: boolean;
}

/** Response of `POST /products/:id/images`. */
export interface ProductImageUploadResult {
  url: string;
  product: Product;
}

// ─────────────────────────────────────────────────────────────────────────────
// Cart
// ─────────────────────────────────────────────────────────────────────────────

import type { DeliveryQuote, LensSelection, LensSelectionInput } from './lenses';
// SPEC-12 F
import type { OrderDelivery } from './delivery-zones';

/** Promo discount kind, as used across cart / promotions. */
export type DiscountType = 'percent' | 'fixed';

/** A single cart line joined to its product (`CartItemView`). */
export interface CartItem {
  id: string;
  productId: string;
  quantity: number;
  /** Free-form configuration (the reserved `lens` key is never returned here). */
  lensOption: unknown | null;
  /** Priced lens choice at current prices; null for a frame as sold. */
  lens: LensSelection | null;
  /** Per-unit lens price (0 without lenses). */
  lensPriceKes: number;
  /** Frame + lens, per unit. `lineTotalKes = unitPriceKes × quantity`. */
  unitPriceKes: number;
  product: {
    id: string;
    slug: string;
    name: string;
    brand: string | null;
    /** Frame price. */
    priceKes: number;
    image: string | null;
  };
  lineTotalKes: number;
}

/** Applied-promo summary embedded in the cart (`AppliedPromoView`). */
export interface AppliedPromo {
  code: string;
  discountType: DiscountType;
  value: number;
  discountKes: number;
}

/** Fully-computed cart returned by every cart endpoint (`CartView`). */
export interface Cart {
  cartId: string;
  items: CartItem[];
  itemCount: number;
  /** Frames + lenses, before discount and VAT. */
  subtotalKes: number;
  /** The lens part of `subtotalKes`. */
  lensesKes: number;
  /** Delivery quote at this subtotal; `totalKes` excludes delivery. */
  delivery: DeliveryQuote;
  promo: AppliedPromo | null;
  discountKes: number;
  vatKes: number;
  totalKes: number;
  /**
   * Only in the answer to an add whose `requestId` was carried out before:
   * whether what it added then is still in the cart, lenses included. Absent
   * for a first add, and from an API older than migration 0111.
   */
  repeat?: { inCart: boolean };
}

/** Body for `POST /cart/items` (`AddCartItemDto`). */
export interface AddCartItemInput {
  productId: string;
  quantity?: number;
  lensOption?: Record<string, unknown>;
  /** Lens configurator choice (ids only, priced server-side). */
  lens?: LensSelectionInput;
}

/** Body for `PATCH /cart/items/:id` (`UpdateCartItemDto`). 0 removes the line. */
export interface UpdateCartItemInput {
  quantity: number;
}

/**
 * Body for `PATCH /cart/items/:id/lens` ("Change lenses"). Ids only — the API
 * prices the choice. `null` takes the lenses off (frame as sold).
 */
export interface UpdateCartItemLensInput {
  lens: LensSelectionInput | null;
}

/** Body for `POST /cart/apply-promo` (`ApplyPromoDto`). */
export interface ApplyPromoInput {
  code: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Orders — checkout, history, tracking, admin
// ─────────────────────────────────────────────────────────────────────────────

/** `order_status` enum. */
export type OrderStatus =
  | 'pending_payment'
  | 'received'
  | 'processing'
  | 'dispatched'
  | 'delivered'
  | 'cancelled';

/** `payment_status` enum. */
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded' | 'partially_refunded';

/** Accepted payment methods at checkout (`CheckoutPaymentMethod`). */
export type CheckoutPaymentMethod = 'cod' | 'mpesa' | 'pesapal';

/** Delivery vs. branch pickup (`CheckoutDeliveryOption`). */
// SPEC-12 F: `station` = collect from a courier pickup station.
export type CheckoutDeliveryOption = 'delivery' | 'pickup' | 'station';

/** Delivery / shipping address captured at checkout (`ShippingAddressDto`). */
export interface ShippingAddress {
  name: string;
  phone: string;
  address: string;
  city: string;
  county: string;
  postal?: string;
}

/**
 * Body for `POST /checkout` (`CheckoutDto`). Deliberately carries NO monetary
 * fields — every amount is recomputed server-side.
 */
export interface CheckoutInput {
  paymentMethod: CheckoutPaymentMethod;
  shippingAddress: ShippingAddress;
  deliveryOption?: CheckoutDeliveryOption;
  promoCode?: string;
  // SPEC-12 F
  /** Required when `deliveryOption` is `station`. */
  pickupStationId?: string;
  /**
   * The branch to collect from when `deliveryOption` is `pickup`. Must be an
   * active branch (else 400 `PICKUP_BRANCH_UNAVAILABLE`); stored on the order
   * as `shipping.pickupBranchId` / `shipping.pickupBranchName`. Optional so
   * older clients keep working, but every client should send it.
   */
  pickupBranchId?: string;
  /** Same-day home delivery (only when the zone offers it, before its cutoff). */
  sameDay?: boolean;
}

/** A single order line joined to a product summary (`OrderItemView`). */
export interface OrderItem {
  id: string;
  productId: string;
  quantity: number;
  /** Unit price paid: frame + lens. Frame = `unitPriceKes − lensPriceKes`. */
  unitPriceKes: number;
  lineTotalKes: number;
  lensOption: unknown | null;
  /** Priced lens snapshot frozen at checkout; null for a frame as sold. */
  lens: LensSelection | null;
  lensPriceKes: number;
  product: {
    id: string;
    slug: string;
    name: string;
    brand: string | null;
    image: string | null;
  } | null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Auth (API-proxied Supabase GoTrue)
// ─────────────────────────────────────────────────────────────────────────────

/** Body for `POST /auth/login`. */
export interface LoginInput {
  email: string;
  password: string;
}

/** Body for `POST /auth/signup`. */
export interface SignupInput {
  email: string;
  password: string;
  fullName?: string;
}

/** Body for `POST /auth/refresh`. */
export interface RefreshInput {
  refreshToken: string;
}

/** Body for `POST /auth/forgot-password` (audit F-22). */
export interface ForgotPasswordInput {
  email: string;
}

/**
 * Body for `POST /auth/reset-password` (audit F-22). No email or user id here
 * — the caller's identity comes from the bearer token, which is the recovery
 * session Supabase attaches to the reset-link redirect.
 */
export interface ResetPasswordInput {
  password: string;
}

/** Normalized authenticated user. */
export interface AuthUser {
  id: string;
  email: string | null;
  fullName: string | null;
  role: string | null;
}

/**
 * `AuthUser` plus the RBAC (CR-01 R1) fields — only `GET /auth/me` (`MeView`)
 * returns these, not login/signup/refresh.
 */
export interface CurrentUser extends AuthUser {
  branchId: string | null;
  /** The caller's full permission set, server-computed from `role_permissions`. */
  permissions: string[];
}

/** A session from login / signup / refresh. */
export interface Session {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: string;
  user: AuthUser;
}

/** Result of login / signup / refresh. `session` is null only on signup that
 *  requires email confirmation. */
export interface AuthResult {
  session: Session | null;
  user: AuthUser;
}

/** Compact order summary used in list endpoints (`OrderSummaryView`). */
export interface OrderSummary {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string | null;
  totalKes: number;
  discountKes: number;
  /**
   * Wave 4: total of manual refunds recorded against the order, KES (0 when
   * none). Customers see "Refunded KES X" when it is above 0.
   */
  refundedKes: number;
  itemCount: number;
  createdAt: string;
  /**
   * C5: when an unpaid order will be cancelled automatically (ISO-8601).
   * Set only while `status === 'pending_payment'`; `null` otherwise.
   */
  expiresAt: string | null;
  /**
   * Customer list (`GET /orders`) only: the first line's first product image
   * as a RAW stored path — resolve it like `product.images`. Null/absent when
   * there is none.
   */
  image?: string | null;
  /**
   * Customer list (`GET /orders`) only: each line's name, quantity and the
   * lens choice + per-unit lens price frozen at checkout.
   */
  lines?: OrderSummaryLine[];
}

/** One line in the customer order list (`OrderSummaryLineView`). */
export interface OrderSummaryLine {
  name: string;
  quantity: number;
  lens: LensSelection | null;
  lensPriceKes: number;
}

/** Full order detail (`OrderDetailView`). */
export interface OrderDetail extends OrderSummary {
  subtotalKes: number;
  vatKes: number;
  shippingKes: number;
  promoCode: string | null;
  shipping: unknown | null;
  notes: string | null;
  /**
   * Proof of payment once paid, else null: M-Pesa receipt, Pesapal
   * confirmation code, `COD-<order_number>` once cash is collected, or
   * `MOCK…` in test mode.
   */
  paymentReference: string | null;
  // SPEC-12 F
  /** Delivery option, zone, pickup station and same-day choice. */
  delivery: OrderDelivery;
  items: OrderItem[];
}

/** Admin list row: order summary plus the customer's contact details. */
export interface AdminOrderSummary extends OrderSummary {
  customer: {
    id: string | null;
    email: string | null;
    fullName: string | null;
    phone: string | null;
  } | null;
}

/** One side of a matched M-Pesa/Pesapal payment, as shown on the admin order detail view. */
export interface OrderPaymentTransaction {
  reference: string;
  amountKes: number;
  /** Payer phone, when the provider supplied one (M-Pesa only). */
  phone: string | null;
  status: string;
  receivedAt: string;
}

/**
 * Admin order detail: `OrderDetail` plus the fulfilment branch (often not
 * yet set — checkout doesn't assign one today) and the matched payment
 * transaction, when one exists (`GET /admin/orders/:id`).
 */
export interface AdminOrderDetail extends OrderDetail {
  branch: { id: string; name: string } | null;
  mpesaTransaction: OrderPaymentTransaction | null;
  pesapalTransaction: OrderPaymentTransaction | null;
  /** The prescription uploaded for this order (most recent), or null. */
  prescription: AdminOrderPrescription | null;
  /** Wave 4: manual refunds recorded against the order, oldest first. */
  refunds: AdminOrderRefund[];
  // SPEC-12 A
  /** Every status the order entered, oldest first, with who moved it. */
  statusHistory: AdminOrderStatusHistoryEntry[];
}

/** One manual refund on the admin order detail (Optex does not refund automatically). */
export interface AdminOrderRefund {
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
 * Prescription linked to an order (admin order detail). `fileName` is the
 * stored file's name; `notes` is null until the schema has a notes column.
 */
export interface AdminOrderPrescription {
  id: string;
  status: PrescriptionStatus;
  createdAt: string;
  fileName: string | null;
  notes: string | null;
}

/**
 * Paginated envelope shared by the customer and admin order list endpoints
 * (`PaginatedOrders<T>`). Note: this uses `data` + `totalPages`, unlike the
 * catalog `Paginated<T>` (which uses `items`).
 */
export interface PaginatedOrders<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Next-step payment instruction returned by checkout (`PaymentInstruction`). */
export interface PaymentInstruction {
  method: string;
  requiresPayment: boolean;
  status: 'confirmed' | 'pending_payment';
  orderId: string;
  amountKes: number;
  message: string;
}

/** Full response from `POST /checkout` (`CheckoutResultView`). */
export interface CheckoutResult {
  order: OrderDetail;
  payment: PaymentInstruction;
}

/** One stage in the order tracking timeline (`TrackingStageView`). */
export interface TrackingStage {
  key: 'received' | 'processing' | 'dispatched' | 'delivered';
  label: string;
  completed: boolean;
  current: boolean;
  // SPEC-12 A
  /** When the order first reached this stage; null if not reached (or skipped). */
  at: string | null;
}

/** Tracking timeline for an order (`OrderTrackingView`). */
export interface OrderTracking {
  orderId: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  cancelled: boolean;
  stages: TrackingStage[];
  // SPEC-12 A
  /** Every status the order entered, oldest first. */
  history: OrderStatusHistoryEntry[];
}

// SPEC-12 A — order status history (migration 0098)

/** One status an order entered (`GET /orders/:id/tracking` → `history`). */
export interface OrderStatusHistoryEntry {
  status: string;
  at: string;
}

/** Who moved an order to a status. */
export type OrderStatusActorType = 'customer' | 'staff' | 'system';

/** One history row on the admin order detail (`GET /admin/orders/:id` → `statusHistory`). */
export interface AdminOrderStatusHistoryEntry {
  id: string;
  /** null for the order's first status (set at checkout). */
  fromStatus: string | null;
  status: string;
  at: string;
  actorType: OrderStatusActorType;
  /** Auth user id of the customer or staff member; null for system. */
  actorId: string | null;
  /** Staff member's name, when the actor is staff and is in the directory. */
  actorName: string | null;
  note: string | null;
}

// end SPEC-12 A

/** Query for `GET /orders` (`ListOrdersQueryDto`). */
export interface ListOrdersQuery {
  page?: number;
  pageSize?: number;
}

/** Query for `GET /admin/orders` (`AdminListOrdersQueryDto`). */
export interface AdminListOrdersQuery {
  status?: OrderStatus;
  paymentStatus?: PaymentStatus;
  /** Filter by payment method, e.g. `cod` for the cash-on-delivery ledger. */
  paymentMethod?: CheckoutPaymentMethod;
  /** C6: matches order number, customer name, phone or email (case-insensitive). */
  search?: string;
  /** C6: created on/after this ISO date or date-time. */
  from?: string;
  /** C6: created on/before this ISO date or date-time (a bare date includes the whole day). */
  to?: string;
  page?: number;
  pageSize?: number;
}

/** Filters for `GET /admin/orders/export` — the list filters without paging. */
export type AdminOrdersExportQuery = Omit<AdminListOrdersQuery, 'page' | 'pageSize'>;

/** Body for `PATCH /admin/orders/:id/status` (`AdminOrderStatusDto`). */
export interface AdminOrderStatusInput {
  status: OrderStatus;
  note?: string;
}

/** Body for `PATCH /admin/orders/:id/cancel` (`AdminDirectCancelDto`) — SPEC-06 R3. */
export interface AdminOrderCancelInput {
  reason?: string;
  /** SPEC-06 R8: a code from `CANCELLATION_REASONS` (customer or staff audience). */
  reasonCode?: CancellationReasonCode;
  acknowledgePaid?: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Payments — M-Pesa + Pesapal + admin ledger
// ─────────────────────────────────────────────────────────────────────────────

/** Body for `POST /payments/mpesa/stk-push` (`MpesaStkPushDto`). */
export interface MpesaStkPushInput {
  orderId: string;
  phone: string;
}

/**
 * Result of initiating an M-Pesa STK push (`MpesaStkPushResult`).
 *
 * An order has at most one live payment attempt at a time. Asking again for the
 * SAME number while a prompt is still live returns that prompt's
 * `checkoutRequestId` rather than sending another, so this call is safe to retry.
 * A different number, or the other payment method, gets a 409 whose `message`
 * says where the live attempt is and how long to wait.
 */
export interface MpesaStkPushResult {
  checkoutRequestId: string;
  merchantRequestId: string | null;
  message: string;
}

/** Body for `POST /payments/mpesa/query` (`MpesaQueryDto`). */
export interface MpesaQueryInput {
  checkoutRequestId: string;
}

/** Resolved M-Pesa STK push status (`MpesaStatusView`). */
export interface MpesaStatus {
  checkoutRequestId: string;
  resultCode: number | null;
  resultDesc: string | null;
  /** Local transaction status (pending | matched | failed | reversed). */
  status: string;
  orderId: string | null;
  paid: boolean;
}

/** Body for `POST /payments/pesapal/initiate` (`PesapalInitiateDto`). */
export interface PesapalInitiateInput {
  orderId: string;
}

/** Result of initiating a Pesapal payment (`PesapalInitiateResult`). */
export interface PesapalInitiateResult {
  orderTrackingId: string;
  redirectUrl: string;
  message: string;
}

/** Query for `GET /payments/pesapal/status` (`PesapalStatusQueryDto`). */
export interface PesapalStatusQuery {
  orderTrackingId: string;
}

/** Resolved Pesapal transaction status (`PesapalStatusView`). */
export interface PesapalStatus {
  orderTrackingId: string;
  paymentStatusDescription: string | null;
  statusCode: number | null;
  /** Local transaction status (pending | matched | failed | reversed). */
  status: string;
  orderId: string | null;
  paid: boolean;
}

/** Payment provider (used by admin list filter + reconcile). */
export type PaymentProvider = 'mpesa' | 'pesapal';

/** Query for `GET /admin/payments` (`AdminListPaymentsQueryDto`). */
export interface AdminListPaymentsQuery {
  provider?: PaymentProvider;
  /** pending | matched | failed | reversed */
  status?: string;
  orderId?: string;
  /** C6: received on/after this ISO date or date-time. */
  from?: string;
  /** C6: received on/before this ISO date or date-time. */
  to?: string;
  page?: number;
  pageSize?: number;
}

/** Filters for `GET /admin/payments/export` — the list filters without paging. */
export type AdminPaymentsExportQuery = Omit<AdminListPaymentsQuery, 'page' | 'pageSize'>;

/** C2: `GET /payments/config` (public). */
export type PaymentsMode = 'mock' | 'sandbox' | 'live';
export interface PaymentsConfig {
  /** `mock` = no provider is contacted; `sandbox` = provider test environment; `live` = real money. */
  mode: PaymentsMode;
  /** C8: `cod` first when cash on delivery is enabled. */
  methods: ('cod' | PaymentProvider)[];
  /**
   * Whether customers may enter promo codes (`PROMO_CODES_ENABLED`, default
   * false — no promotions at launch). Hide every promo box when false; the
   * API answers 400 `PROMO_CODES_DISABLED` to a code anyway.
   */
  promoCodes: boolean;
}

/** C9: body for `POST /payments/mock/complete` (mock mode only). */
export interface MockCompletePaymentInput {
  /** The mock reference: an M-Pesa `ws_MOCK_…` CheckoutRequestID or a Pesapal `MOCK-…` tracking id. */
  reference: string;
  outcome: 'success' | 'failure';
}

export interface MockCompletePaymentResult {
  reference: string;
  provider: PaymentProvider;
  orderId: string | null;
  orderNumber: string | null;
  status: string;
  paid: boolean;
}

/** C8: body for `POST /admin/orders/:id/cod-collected`. */
export interface MarkCodCollectedInput {
  note?: string;
}

/** C6: body for `POST /admin/payments/attention/resolve`. Supply `orderId` or `transactionId`. */
export interface ResolvePaymentAttentionInput {
  orderId?: string;
  transactionId?: string;
  outcome: 'refunded_manually' | 'no_action';
  note: string;
}

export interface ResolvePaymentAttentionResult {
  id: string;
  orderId: string | null;
  transactionId: string | null;
  outcome: 'refunded_manually' | 'no_action';
  resolvedAt: string;
}

/** C1: body for `POST /me/delete`. */
export interface DeleteAccountInput {
  confirm: true;
}

/** A unified payment-transaction row for the admin list (`AdminPaymentView`). */
export interface AdminPayment {
  id: string;
  provider: PaymentProvider;
  reference: string;
  amountKes: number | null;
  status: string;
  orderId: string | null;
  orderNumber: string | null;
  customerPhone: string | null;
  method: string | null;
  receivedAt: string;
}

/**
 * Paginated payments envelope (`PaginatedPayments<T>`). Note: uses `items` and
 * has NO `totalPages` (distinct from `PaginatedOrders<T>`).
 */
export interface PaginatedPayments<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

/** Body for `POST /admin/payments/:id/reconcile` (`ReconcilePaymentDto`). */
export interface ReconcilePaymentInput {
  provider: PaymentProvider;
}

/** Body for `POST /admin/payments/:id/link` (`LinkPaymentDto`). */
export interface LinkPaymentInput {
  provider: PaymentProvider;
  /** Human-readable order number to link the orphan payment to. */
  orderNumber: string;
}

/** Result of an admin reconcile action (`ReconcileResult`). */
export interface ReconcileResult {
  provider: PaymentProvider;
  transactionId: string;
  previousStatus: string;
  status: string;
  orderId: string | null;
  orderMarkedPaid: boolean;
  changed: boolean;
  detail: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Appointments
// ─────────────────────────────────────────────────────────────────────────────

/** `appt_status` enum. */
export type AppointmentStatus =
  | 'pending'
  | 'confirmed'
  | 'rescheduled'
  | 'cancelled'
  | 'completed'
  /** Customer did not attend (migration 0047). Admin-set only. */
  | 'no_show';

/** Recognized appointment kinds (`appointments.type` free-text column). */
export type AppointmentType = 'eye_test' | 'frame_fitting' | 'consultation';

/** An `appointments` row (`AppointmentDto`). */
export interface Appointment {
  id: string;
  customer_id: string | null;
  branch_id: string;
  type: string;
  /** UTC ISO-8601 timestamptz. */
  scheduled_at: string;
  status: AppointmentStatus;
  contact_name: string | null;
  contact_phone: string | null;
  notes: string | null;
  created_at: string;
  /** Consultation type (0082); absent on APIs older than it. */
  consultation_type_id?: string | null;
  /** Optometrist the customer asked for; null = any available (0082). */
  optometrist_id?: string | null;
  /** When reception checked the patient in (0082). */
  checked_in_at?: string | null;
}

/** Query for `GET /appointments/slots` (`SlotsQueryDto`). */
export interface SlotsQuery {
  branchId: string;
  /** YYYY-MM-DD (Africa/Nairobi). */
  date: string;
  /** Only slots this optometrist can take (auth user id). Omit = any available. */
  optometristId?: string;
  /**
   * Consultation type being booked (0082). A type longer than the branch slot
   * is offered only where every slot it overlaps is free. Omit = one slot.
   */
  consultationTypeId?: string;
}

/** Response of `GET /appointments/slots` (`SlotsResponseDto`). */
export interface Slots {
  branchId: string;
  date: string;
  /** Free slot start times as 24h HH:MM, ascending. */
  slots: string[];
  /** The branch's slot length in minutes (wave 3; 30 by default). */
  slotMinutes?: number;
  /**
   * Wave 4 (0087): set when a holiday or closure leaves no slot that day.
   * Show "Closed: <reason>".
   */
  closedReason?: string | null;
  /** Wave 4: closures on this date, including partial ones. */
  closures?: import('./content-closures').SlotClosure[];
}

/** Body for `POST /appointments` (`CreateAppointmentDto`). */
export interface CreateAppointmentInput {
  branchId: string;
  /** YYYY-MM-DD */
  date: string;
  /** 24h HH:MM */
  time: string;
  type?: AppointmentType;
  notes?: string;
  /** Consultation type id (`GET /appointments/consultation-types`). */
  consultationTypeId?: string;
  /** Preferred optometrist (`GET /appointments/optometrists`); omit for any available. */
  optometristId?: string;
}

/**
 * An appointment as returned by `GET /admin/appointments` — the base row plus
 * resolved customer and branch names (gap G-9). `customer` is null for
 * admin-created walk-in bookings, which carry `contact_name`/`contact_phone`.
 */
export interface AdminAppointment extends Appointment {
  customer: { full_name: string | null; email: string | null; phone: string | null } | null;
  branch: { name: string } | null;
}

/** Body for `PATCH /appointments/:id/reschedule` (`RescheduleAppointmentDto`). */
export interface RescheduleAppointmentInput {
  /** YYYY-MM-DD */
  date: string;
  /** 24h HH:MM */
  time: string;
}

/** Query for `GET /admin/appointments` (`AdminAppointmentQueryDto`). */
export interface AdminAppointmentQuery extends AdminListQuery {
  branchId?: string;
  status?: AppointmentStatus;
  /** YYYY-MM-DD */
  date?: string;
  /** Inclusive range, YYYY-MM-DD (wave 3). */
  from?: string;
  to?: string;
  sort?: 'scheduled_at' | 'created_at' | 'status';
}

/** Body for `PATCH /admin/appointments/:id` (`UpdateAppointmentDto`). */
export interface UpdateAppointmentInput {
  status?: AppointmentStatus;
  /** YYYY-MM-DD — supply with `time` to move the slot. */
  date?: string;
  /** 24h HH:MM — supply with `date` to move the slot. */
  time?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Eye records (clinical intake from /eye-care)
// ─────────────────────────────────────────────────────────────────────────────

/** Review lifecycle of an `eye_records` row (`eye_record_status`, 0037). */
export type EyeRecordStatus = 'submitted' | 'reviewed' | 'archived';

/** An `eye_records` row (`EyeRecordDto`). */
export interface EyeRecord {
  id: string;
  customer_id: string;
  appointment_id: string | null;
  /** Branch the intake was taken at, from the linked appointment (0038). */
  branch_id: string | null;
  full_name: string;
  age: number | null;
  phone: string;
  email: string | null;
  gender: string | null;
  /** Selected health-history labels, e.g. ["Diabetes","Glaucoma"]. */
  conditions: string[];
  history_notes: string | null;
  sphere_od: number | null;
  sphere_os: number | null;
  cyl_od: number | null;
  cyl_os: number | null;
  axis_od: number | null;
  axis_os: number | null;
  add_od: number | null;
  add_os: number | null;
  pd_od: number | null;
  pd_os: number | null;
  status: EyeRecordStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

/**
 * Body for `POST /eye-records` (`CreateEyeRecordDto`).
 *
 * Every prescription value is optional — the intake form invites the customer
 * to leave them blank and be tested fresh.
 */
export interface CreateEyeRecordInput {
  appointmentId?: string;
  fullName: string;
  age?: number;
  phone: string;
  email?: string;
  gender?: string;
  conditions?: string[];
  historyNotes?: string;
  sphereOd?: number;
  sphereOs?: number;
  cylOd?: number;
  cylOs?: number;
  axisOd?: number;
  axisOs?: number;
  addOd?: number;
  addOs?: number;
  pdOd?: number;
  pdOs?: number;
}

/**
 * An eye record as returned by the admin endpoints — the base row plus the
 * resolved branch name (`AdminEyeRecordDto`), so the review queue can show
 * where the intake was taken without a round trip per row.
 */
export interface AdminEyeRecord extends EyeRecord {
  branch: { name: string } | null;
}

/** Query for `GET /admin/eye-records` (`EyeRecordQueryDto`). */
export interface EyeRecordQuery {
  customerId?: string;
  status?: EyeRecordStatus;
}

/** Body for `PATCH /admin/eye-records/:id` (`UpdateEyeRecordStatusDto`). */
export interface UpdateEyeRecordStatusInput {
  status: EyeRecordStatus;
}

// ─────────────────────────────────────────────────────────────────────────────
// Prescriptions
// ─────────────────────────────────────────────────────────────────────────────

/** A `prescriptions` row (`PrescriptionRow`). */
export interface Prescription {
  id: string;
  customer_id: string | null;
  order_id: string | null;
  file_url: string | null;
  sphere_od: number | null;
  sphere_os: number | null;
  cyl_od: number | null;
  cyl_os: number | null;
  axis_od: number | null;
  axis_os: number | null;
  pd: number | null;
  /** `pres_status` enum — mirrors the database, not a free-form string. */
  status: PrescriptionStatus;
  processed_at: string | null;
  created_at: string;
}

/** Values of the `pres_status` enum. */
export type PrescriptionStatus = 'pending' | 'processed';

/**
 * Body for `PATCH /admin/prescriptions/:id` (`UpdatePrescriptionStatusDto`).
 * `processed_at` is server-derived and deliberately not accepted here.
 */
export interface UpdatePrescriptionStatusInput {
  status: PrescriptionStatus;
}

/**
 * Optional measurement fields submitted alongside a prescription file upload
 * (`UploadPrescriptionDto`). Sent as multipart form-data fields together with
 * the binary `file`.
 */
export interface UploadPrescriptionFields {
  sphere_od?: number;
  sphere_os?: number;
  cyl_od?: number;
  cyl_os?: number;
  axis_od?: number;
  axis_os?: number;
  pd?: number;
  order_id?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Addresses
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A saved address (`AddressRow`). Field names deliberately match
 * `ShippingAddressDto` (`name`, `phone`, `address`, `city`, `county`,
 * `postal`) so a saved row maps onto the checkout payload with no
 * translation.
 */
export interface Address {
  id: string;
  customer_id: string;
  label: string | null;
  name: string;
  phone: string;
  address: string;
  city: string;
  county: string;
  postal: string | null;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

/** Body for `POST /addresses` (`CreateAddressDto`). */
export interface CreateAddressInput {
  label?: string;
  name: string;
  phone: string;
  address: string;
  city: string;
  county: string;
  postal?: string;
  isDefault?: boolean;
}

/** Body for `PATCH /addresses/:id` (`UpdateAddressDto`) — every field optional. */
export type UpdateAddressInput = Partial<CreateAddressInput>;

// ─────────────────────────────────────────────────────────────────────────────
// Wishlist
// ─────────────────────────────────────────────────────────────────────────────

/** A saved product (`WishlistItemView`), with enough product data to render the wishlist page in one call. */
export interface WishlistItem {
  productId: string;
  addedAt: string;
  product: {
    id: string;
    slug: string;
    name: string;
    brand: string | null;
    priceKes: number;
    image: string | null;
    /** `false` means discontinued/deactivated — the row survives, the product just isn't purchasable. */
    isActive: boolean;
  };
}

/** Query for `GET /admin/prescriptions` (`PrescriptionQueryDto`). */
export interface PrescriptionQuery extends AdminListQuery {
  /** Filter by `customers.id` (the `prescriptions.customer_id` value). */
  customerId?: string;
  status?: PrescriptionStatus;
  sort?: 'created_at' | 'processed_at';
}

/** A short-lived signed download URL (prescriptions download endpoints). */
export interface SignedDownloadUrl {
  url: string;
  expiresIn: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Notifications
// ─────────────────────────────────────────────────────────────────────────────

export type NotificationCategory = 'order' | 'appointment' | 'offer';

/** A `customer_notifications` row (`NotificationDto`). */
export interface NotificationItem {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string;
  /** In-app path to navigate to, when there is one, e.g. `/orders/<id>/tracking`. */
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

/** Query for `GET /notifications` (`NotificationQueryDto`). */
export interface NotificationQuery {
  category?: NotificationCategory;
  unreadOnly?: boolean;
  page?: number;
  pageSize?: number;
}

/** Paginated envelope for `GET /notifications`. */
export interface PaginatedNotifications {
  data: NotificationItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Reviews
// ─────────────────────────────────────────────────────────────────────────────

/** `review_status` enum. */
export type ReviewStatus = 'pending' | 'approved' | 'flagged';

/** A `product_reviews` row (`ReviewDto`). No `title` column exists. */
export interface Review {
  id: string;
  product_id: string;
  customer_id: string;
  rating: number;
  body: string | null;
  status: ReviewStatus;
  admin_reply: string | null;
  /**
   * True when the author had ordered this product at the time of writing
   * (migration 0024, audit F-12). Set once at insert and never recomputed, so a
   * later refund does not rewrite what was true when they wrote it.
   */
  verified_purchase: boolean;
  created_at: string;
}

/**
 * A review as listed in the admin moderation table (`AdminReviewDto`), with the
 * author and product names resolved so the UI has more than uuids to render.
 */
export interface AdminReview extends Review {
  customer_name: string | null;
  product_name: string | null;
}

/** Aggregate rating summary (`ReviewAggregateDto`). */
export interface ReviewAggregate {
  averageRating: number | null;
  count: number;
}

/** Public response for `GET /products/:productId/reviews` (`ProductReviewsResponseDto`). */
export interface ProductReviews {
  reviews: Review[];
  aggregate: ReviewAggregate;
}

/**
 * Body for `POST /products/:productId/reviews` (`CreateReviewDto`). `title` is
 * accepted by the API but NOT persisted (no `title` column).
 */
export interface CreateReviewInput {
  rating: number;
  title?: string;
  body?: string;
}

/** Body for `PATCH /admin/reviews/:id` (`UpdateReviewDto`). */
export interface UpdateReviewInput {
  status?: ReviewStatus;
  admin_reply?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Promotions — validation, promo codes, promo banners
// ─────────────────────────────────────────────────────────────────────────────

/** Body for `POST /promo/validate` (`ValidatePromoDto`). */
export interface ValidatePromoInput {
  code: string;
  subtotalKes?: number;
}

/** Response of `POST /promo/validate` (`PromoValidationResultDto`). */
export interface PromoValidationResult {
  valid: boolean;
  code: string;
  discountType?: DiscountType;
  discountValue?: number;
  discountKes?: number;
  message: string;
}

/**
 * A `promo_codes` row. The admin list/create/update endpoints type these as
 * `unknown` in the API; this is the documented column shape.
 */
export interface PromoCode {
  id: string;
  code: string;
  discount_type: DiscountType;
  value: number;
  category_id: string | null;
  max_uses: number | null;
  uses: number;
  starts_at: string | null;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
  [key: string]: unknown;
}

/** Body for `POST /admin/promo-codes` (`CreatePromoCodeDto`). */
export interface CreatePromoCodeInput {
  code: string;
  discount_type: DiscountType;
  value: number;
  category_id?: string;
  max_uses?: number;
  starts_at?: string;
  expires_at?: string;
  is_active?: boolean;
}

/** Body for `PATCH /admin/promo-codes/:id` (`UpdatePromoCodeDto`). */
export type UpdatePromoCodeInput = Partial<CreatePromoCodeInput>;

/** A `promo_banners` row (typed as `unknown` in the API; documented shape). */
export interface PromoBanner {
  id: string;
  image_url: string;
  target_url: string | null;
  headline: string | null;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  [key: string]: unknown;
}

/** Body for `POST /admin/promo-banners` (`CreatePromoBannerDto`). */
export interface CreatePromoBannerInput {
  image_url: string;
  target_url?: string;
  headline?: string;
  starts_at?: string;
  ends_at?: string;
  is_active?: boolean;
  sort_order?: number;
}

/** Body for `PATCH /admin/promo-banners/:id` (`UpdatePromoBannerDto`). */
export type UpdatePromoBannerInput = Partial<CreatePromoBannerInput>;

/** Response of the admin promo code / banner delete endpoints. */
export interface DeletionResult {
  id: string;
  deleted: true;
}

// ─────────────────────────────────────────────────────────────────────────────
// Branches
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Opening hours for a single weekday: `[open, close]` 24h `HH:MM`, or null when
 * closed (`BranchHoursDto`).
 */
export type BranchDayHours = [string, string] | null;

/** Opening hours keyed by short weekday name. */
export interface BranchHours {
  mon?: BranchDayHours;
  tue?: BranchDayHours;
  wed?: BranchDayHours;
  thu?: BranchDayHours;
  fri?: BranchDayHours;
  sat?: BranchDayHours;
  sun?: BranchDayHours;
}

/** Why an order line could not be put back in the cart by a reorder. */
export type ReorderUnavailableReason =
  | 'discontinued'
  | 'out_of_stock'
  | 'limited_stock'
  /** Added frame-only: the past lens choice is no longer offered (`added === requested`). */
  | 'lens_unavailable';

/** One order line a reorder could not fully restore (`POST /orders/:id/reorder`). */
export interface ReorderUnavailableItem {
  productId: string;
  name: string;
  reason: ReorderUnavailableReason;
  /** Quantity on the original order line. */
  requested: number;
  /** Quantity actually added (non-zero for `limited_stock` and `lens_unavailable`). */
  added: number;
}

/** Result of `POST /orders/:id/reorder`. */
export interface ReorderResult {
  /** Number of order lines added to the cart (fully or partly). */
  added: number;
  unavailable: ReorderUnavailableItem[];
  /** The caller's cart after the reorder. */
  cart: Cart;
  /**
   * Only when this `requestId` had added every line before: whether any of them
   * is still in the cart.
   */
  repeat?: { inCart: boolean };
}

/** A `branches` row (`BranchDto` / `BranchRow`). */
export interface Branch {
  id: string;
  slug: string;
  name: string;
  address: string | null;
  /** Town or city (migration 0076). */
  town: string | null;
  phone: string | null;
  lat: number | null;
  lng: number | null;
  hours: Record<string, unknown> | null;
  /** Client-supplied map share link, for directions when lat/lng are unknown. */
  maps_url: string | null;
  is_active: boolean;
  /** Max concurrent non-cancelled bookings per slot at this branch (SPEC-04 R6). */
  capacity: number;
  created_at: string;
}

/** Body for `POST /branches` (`CreateBranchDto`). */
export interface CreateBranchInput {
  slug: string;
  name: string;
  address?: string;
  town?: string;
  /** https only. */
  maps_url?: string;
  phone?: string;
  lat?: number;
  lng?: number;
  hours?: BranchHours;
  is_active?: boolean;
  capacity?: number;
}

/**
 * Body for `PATCH /branches/:id` (`UpdateBranchDto`). `town` and `maps_url`
 * accept `null` to clear the stored value.
 */
export type UpdateBranchInput = Partial<Omit<CreateBranchInput, 'town' | 'maps_url'>> & {
  town?: string | null;
  maps_url?: string | null;
};

// ─────────────────────────────────────────────────────────────────────────────
// Account ("me")
// ─────────────────────────────────────────────────────────────────────────────

/** Response of the `me` endpoints (`MeProfileDto`). */
export interface MeProfile {
  /** Supabase `auth.users.id`. Stable identity. */
  id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
  /** False when the response is a minimal token-only identity. */
  has_profile: boolean;
}

/** Body for `PATCH /me` (`UpdateMeDto`). */
export interface UpdateMeInput {
  full_name?: string;
  /** `null` removes the number. */
  phone?: string | null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Contact
// ─────────────────────────────────────────────────────────────────────────────

/** Body for `POST /contact` (`ContactDto`). */
export interface ContactInput {
  name: string;
  email: string;
  phone?: string;
  subject?: string;
  message: string;
}

/** Response of `POST /contact`. */
export interface ContactResult {
  ok: true;
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin metrics — dashboard + analytics
// ─────────────────────────────────────────────────────────────────────────────

/** Rolling dashboard window (`DashboardRange`). */
export type DashboardRange = '7d' | '30d' | '90d';

/** Query for `GET /admin/dashboard` (`DashboardQueryDto`). */
export interface DashboardQuery {
  range?: DashboardRange;
  // SPEC-12 B
  /** Custom window start (ISO-8601). With `to`, overrides `range`; the response says `range: 'custom'`. */
  from?: string;
  /** Custom window end, inclusive (ISO-8601). */
  to?: string;
}

/** A single high-level KPI tile (`DashboardKpis`). */
export interface DashboardKpis {
  totalRevenueKes: number;
  orderCount: number;
  customerCount: number;
  averageOrderValueKes: number;
}

/** A recent order row for the dashboard list (`RecentOrder`). */
export interface RecentOrder {
  id: string;
  orderNumber: string;
  customerEmail: string | null;
  totalKes: number;
  status: string;
  paymentStatus: string;
  paymentMethod: string | null;
  createdAt: string;
}

/** A top-selling product aggregated from `order_items` (`TopProduct`). */
export interface TopProduct {
  productId: string;
  name: string;
  sku: string;
  units: number;
  revenueKes: number;
}

/** One point on the daily revenue time-series (`DailyRevenuePoint`). */
export interface DailyRevenuePoint {
  /** YYYY-MM-DD */
  date: string;
  revenueKes: number;
  orders: number;
}

/** Full `GET /admin/dashboard` payload (`DashboardResponse`). */
export interface DashboardResponse {
  range: string;
  from: string;
  to: string;
  kpis: DashboardKpis;
  recentOrders: RecentOrder[];
  topProducts: TopProduct[];
  dailyRevenue: DailyRevenuePoint[];
  /** Share of paid orders by payment rail (gap G-4). */
  paymentMethods: PaymentMethodBreakdown[];
  /** Calendar-scoped KPI figures, independent of `range`. */
  snapshot: DashboardSnapshot;
}

/**
 * Point-in-time figures that do not vary with the dashboard range
 * (`DashboardSnapshot`). The KPI cards read "Revenue (Month)", "Orders Today"
 * and "Appointments Today" — calendar questions the range-scoped `kpis` block
 * cannot answer.
 */
export interface DashboardSnapshot {
  revenueMonthKes: number;
  ordersToday: number;
  appointmentsToday: number;
}

/**
 * Share of paid orders by payment rail (`PaymentMethodBreakdown`).
 * `share` is a percentage of order COUNT, not revenue. Orders with no recorded
 * method appear as `unknown` so the shares always total 100.
 */
export interface PaymentMethodBreakdown {
  method: string;
  orders: number;
  revenueKes: number;
  share: number;
}

/** Query for `GET /admin/analytics` (`AnalyticsQueryDto`). */
export interface AnalyticsQuery {
  /** Inclusive start date (ISO-8601). Defaults to 30 days ago. */
  from?: string;
  /** Inclusive end date (ISO-8601). Defaults to now. */
  to?: string;
}

/** Sales summary block for the analytics report (`SalesSummary`). */
export interface SalesSummary {
  totalRevenueKes: number;
  orderCount: number;
  unitsSold: number;
  averageOrderValueKes: number;
}

/** One bucket of the order-volume-by-day series (`OrderVolumePoint`). */
export interface OrderVolumePoint {
  date: string;
  orders: number;
  revenueKes: number;
}

/** Revenue grouped by product category (`CategoryRevenue`). */
export interface CategoryRevenue {
  categoryId: string | null;
  categoryName: string;
  revenueKes: number;
  units: number;
  /**
   * Revenue change vs the preceding window of equal length, as a percentage.
   * `null` when that window had no revenue for this category — "no prior data"
   * and "flat" are different answers, and a 0% badge on a brand-new category
   * would be misleading.
   */
  growthPct: number | null;
}

/** Full `GET /admin/analytics` payload (`AnalyticsResponse`). */
export interface AnalyticsResponse {
  from: string;
  to: string;
  summary: SalesSummary;
  topProducts: TopProduct[];
  orderVolumeByDay: OrderVolumePoint[];
  revenueByCategory: CategoryRevenue[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin customers
// ─────────────────────────────────────────────────────────────────────────────

/** An order as embedded in the admin customer list (`CustomerOrderSummaryDto`). */
export interface CustomerOrderSummary {
  id: string;
  order_number: string;
  total_kes: number;
  status: string;
}

/** A `customers` row with orders embedded (`AdminCustomerDto`). */
export interface AdminCustomer {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  created_at: string;
  /** When an admin deactivated this account, or null if active. */
  deactivated_at: string | null;
  orders: CustomerOrderSummary[];
}

/** Body for `PATCH /admin/customers/:id` (`SetCustomerStatusDto`). */
export interface SetCustomerStatusInput {
  status: 'active' | 'deactivated';
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin inventory
// ─────────────────────────────────────────────────────────────────────────────

/** A branch column in the inventory grid (`InventoryBranchDto`). */
export interface InventoryBranch {
  id: string;
  name: string;
}

/** The product an inventory row belongs to (`InventoryProductDto`). */
export interface InventoryProduct {
  id: string;
  name: string;
  sku: string;
  category_name: string | null;
}

/** One `inventory` row: stock of a product at a branch (`InventoryItemDto`). */
export interface InventoryItem {
  product_id: string;
  branch_id: string;
  stock: number;
  product: InventoryProduct;
}

/**
 * `GET /admin/inventory` payload (`InventoryResponseDto`) — one page of the
 * grid. Paged by product: `products` is this page's rows in display order
 * (including a product with no stock rows yet), `items` their stock at
 * `branches`, and `total` the matching product count across all pages.
 */
export interface InventoryResponse {
  branches: InventoryBranch[];
  products: InventoryProduct[];
  items: InventoryItem[];
  total: number;
  page: number;
  limit: number;
}

/** Query for `GET /admin/inventory`. `limit` is products per page (1-200, default 50). */
export interface AdminInventoryQuery {
  page?: number;
  limit?: number;
  /** Product name or SKU contains this. */
  search?: string;
  categoryId?: string;
  /** Only products with a row at or below its reorder point. */
  lowStockOnly?: boolean;
  /** Include inactive (archived) products. */
  includeInactive?: boolean;
}

/** One cache-vs-serial comparison returned by `GET /admin/inventory/reconciliation`. */
export interface InventoryReconciliationItem {
  product_id: string;
  product_name: string;
  product_sku: string;
  branch_id: string;
  branch_name: string;
  cached_stock: number;
  serial_stock: number;
  difference: number;
}

export interface InventoryReconciliationResponse {
  /** Only the product/branch pairs whose cache differs from the serial count. */
  items: InventoryReconciliationItem[];
  /** Product/branch pairs compared, matching or not. */
  checked: number;
  reconciled: boolean;
}

export interface SerialLedgerEntry {
  id: string;
  serial_id: string;
  movement_type: string;
  from_branch_id: string | null;
  to_branch_id: string | null;
  reference_type: string;
  reference_id: string | null;
  actor_user_id: string | null;
  actor_role: string | null;
  created_at: string;
}

/**
 * One in-stock unit, from `GET /admin/inventory/serials`. Transfers move
 * `serial_ids` and a `remove` adjustment names one, so the admin pickers need
 * to enumerate what a branch is actually holding.
 */
export interface InventorySerial {
  serial_id: string;
  serial_number: string;
  product_id: string;
  product_name: string;
  product_sku: string | null;
  branch_id: string | null;
  status: string;
  received_at: string;
  cost_price_kes: number | null;
}

export interface SerialHistory {
  serial_id: string;
  serial_number: string;
  product_id: string;
  product_name: string;
  current_status: string | null;
  current_branch_id: string | null;
  movements: SerialLedgerEntry[];
}

export interface AgingSerial {
  serial_id: string;
  serial_number: string;
  product_id: string;
  product_name: string;
  branch_id: string;
  received_at: string;
  days_on_shelf: number;
  cost_price_kes: number | null;
}

// ── R2 inventory workflows ─────────────────────────────────────────────────
export interface Supplier {
  id: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  is_active: boolean;
  created_at: string;
}
/**
 * Body for `POST /admin/suppliers` (`CreateSupplierDto`).
 *
 * Mirrors the DTO rather than being derived from `Supplier`. The row type has
 * `string | null` on every optional column, but the DTO validates them with
 * `@IsOptional() @IsString()`, which rejects an explicit `null` — deriving
 * from `Supplier` therefore typed callers into sending a body the API would
 * refuse, and made `Create`/`Update` disagree on `null` vs `undefined`.
 * Omit a field to leave the column NULL.
 */
export interface CreateSupplierInput {
  name: string;
  contact_name?: string;
  phone?: string;
  email?: string;
  address?: string;
}

/** Body for `PATCH /admin/suppliers/:id` (`UpdateSupplierDto`). */
export type UpdateSupplierInput = Partial<CreateSupplierInput> & {
  is_active?: boolean;
};
export interface GrnItem {
  id: string;
  product_id: string;
  product_name: string | null;
  product_sku: string | null;
  unit_cost_kes: number;
  quantity_ordered: number;
}
export interface Grn {
  id: string;
  grn_number: string;
  supplier_id: string;
  branch_id: string;
  status: 'draft' | 'posted';
  notes: string | null;
  created_at: string;
  posted_at: string | null;
  /** Wave 4: purchase order this GRN was received against, if any. */
  purchase_order_id?: string | null;
  items: GrnItem[];
}
export interface CreateGrnItemInput {
  product_id: string;
  unit_cost_kes: number;
  quantity_ordered: number;
}
export interface CreateGrnInput {
  supplier_id: string;
  branch_id: string;
  notes?: string;
  /** Wave 4: receive against a sent / partially received purchase order. */
  purchase_order_id?: string;
  items: CreateGrnItemInput[];
}
export interface PostGrnInput {
  serials: { grn_item_id: string; serial_number: string }[];
}
export interface TransferItem {
  serial_id: string;
  serial_number: string;
  product_name: string | null;
  status: 'in_transit' | 'received' | 'lost';
}
export interface Transfer {
  id: string;
  transfer_number: string;
  from_branch_id: string;
  to_branch_id: string;
  status: 'pending' | 'in_transit' | 'received' | 'cancelled';
  notes: string | null;
  dispatched_at: string | null;
  received_at: string | null;
  items: TransferItem[];
}
export interface DispatchTransferInput {
  from_branch_id: string;
  to_branch_id: string;
  serial_ids: string[];
  notes?: string;
}
export interface ReceiveTransferInput {
  received?: string[];
  lost?: { serial_id: string; reason_code: string }[];
}
export interface AdjustmentLine {
  serial_id: string | null;
  product_id: string | null;
  product_name: string | null;
  reason_code: string;
  direction: 'add' | 'remove';
}
export interface Adjustment {
  id: string;
  branch_id: string;
  notes: string | null;
  created_at: string;
  items: AdjustmentLine[];
}
export interface CreateAdjustmentInput {
  branch_id: string;
  notes?: string;
  items: {
    direction: 'add' | 'remove';
    serial_id?: string;
    product_id?: string;
    reason_code: string;
  }[];
}
export interface AdjustmentReason {
  id: string;
  description: string;
}
export interface StockCountItem {
  serial_id: string | null;
  scanned_serial_number: string | null;
  product_id: string | null;
  product_name: string | null;
  expected: boolean;
  found: boolean;
}
export interface StockCount {
  id: string;
  branch_id: string;
  status: 'in_progress' | 'completed' | 'cancelled';
  started_at: string;
  completed_at: string | null;
  items: StockCountItem[];
}
export interface ScanStockCountInput {
  scans: { serial_number: string; product_id?: string }[];
}

// ── Order cancellation (SPEC-06) ────────────────────────────────────────────

/** A customer's request to cancel an order, as the admin panel sees it. */
export interface AdminCancellationRequest {
  id: string;
  order_id: string;
  reason: string | null;
  /** Coded reason (see `CANCELLATION_REASONS`); null on requests made before codes existed. */
  reason_code?: string | null;
  status: 'pending' | 'approved' | 'declined';
  status_at_request: string;
  decline_reason: string | null;
  decided_at: string | null;
  created_at: string;
  orderNumber: string | null;
  orderStatus: string | null;
  paymentStatus: string | null;
  totalKes: number | null;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  /** The order moved to a later stage while the request sat pending. */
  movedSinceRequest: boolean;
}

/** Eligibility + any open request, for a customer's own order. */
export interface CancellationStatus {
  orderId: string;
  canRequest: boolean;
  ineligibleReason: string | null;
  windowHours: number;
  request: {
    id: string;
    status: 'pending' | 'approved' | 'declined';
    reason: string | null;
    decline_reason: string | null;
    created_at: string;
    decided_at: string | null;
  } | null;
}

/** Money the system deliberately does not act on — SPEC-06 R5 and R7. */
export interface PaymentsNeedingAttention {
  /** Paid, then cancelled. No automatic refund: someone must decide. */
  paidAndCancelled: {
    orderId: string;
    orderNumber: string;
    totalKes: number;
    paymentMethod: string | null;
    updatedAt: string | null;
  }[];
  /**
   * C5: a payment that landed on an order that was no longer awaiting payment
   * (expired or cancelled). Recorded, never revives the order.
   */
  latePayments?: {
    id: string;
    provider: 'mpesa' | 'pesapal';
    reference: string | null;
    amountKes: number | null;
    orderId: string | null;
    orderNumber: string | null;
    orderStatus: string | null;
    receivedAt: string;
  }[];
  /** Provider-reversed transactions. Recorded, never acted on automatically. */
  reversed: {
    id: string;
    provider: 'mpesa' | 'pesapal';
    reference: string | null;
    amountKes: number | null;
    orderId: string | null;
    orderNumber: string | null;
    receivedAt: string;
  }[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin staff (CR-01 R1)
// ─────────────────────────────────────────────────────────────────────────────

/** A `roles` row (`RoleDto`), for the Staff page's role picker. */
export interface Role {
  id: string;
  name: string;
  description: string;
  is_branch_scoped: boolean;
}

/** A `staff_users` row with its role and branch names embedded (`AdminStaffDto`). */
export interface AdminStaff {
  id: string;
  auth_user_id: string;
  full_name: string;
  email: string;
  role_id: string;
  role_name: string;
  branch_id: string | null;
  branch_name: string | null;
  /** When an admin deactivated this account, or null if active. */
  deactivated_at: string | null;
  created_at: string;
  /** Optometrist registration number (doctor role only, 0082). */
  registration_number?: string | null;
}

/** Body for `POST /admin/staff` (`CreateStaffDto`). */
export interface CreateStaffInput {
  email: string;
  password: string;
  fullName: string;
  roleId: string;
  /** Required when the role is branch-scoped. */
  branchId?: string;
}

/** Body for `PATCH /admin/staff/:id` (`UpdateStaffDto`). Every field optional. */
export interface UpdateStaffInput {
  roleId?: string;
  /** `null` clears the assignment; `undefined` leaves it unchanged. */
  branchId?: string | null;
  fullName?: string;
  /** Doctor role only; `null` or `''` clears it (400 REGISTRATION_DOCTOR_ONLY otherwise). */
  registrationNumber?: string | null;
}

/** Body for `PATCH /admin/staff/:id/status` (`SetStaffStatusDto`). */
export interface SetStaffStatusInput {
  status: 'active' | 'deactivated';
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin audit log (CR-01 R1 1d)
// ─────────────────────────────────────────────────────────────────────────────

/** An `audit_log` row (`AuditLogEntryDto`). */
export interface AuditLogEntry {
  id: string;
  actor_user_id: string;
  /** The actor's role AT THE TIME of the action — may differ from their role now. */
  actor_role: string;
  /** `resource.verb`, e.g. `'staff.create'`, `'orders.status_change'`. */
  action: string;
  resource_type: string;
  resource_id: string | null;
  branch_id: string | null;
  before: unknown;
  after: unknown;
  metadata: unknown;
  created_at: string;
}

/** Query for `GET /admin/audit-log` (`AdminAuditLogQueryDto`). */
export interface AdminAuditLogQuery {
  resourceType?: string;
  /** Scope to one record's history, e.g. an order or appointment id. */
  resourceId?: string;
  actorUserId?: string;
  branchId?: string;
  /** ISO 8601 */
  from?: string;
  /** ISO 8601 */
  to?: string;
  page?: number;
  pageSize?: number;
}

/** Paginated envelope for `GET /admin/audit-log`. */
export interface PaginatedAuditLog {
  data: AuditLogEntry[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
