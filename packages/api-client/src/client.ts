/**
 * The OPTEX API client factory.
 *
 * `createApiClient` returns a strongly-typed client whose namespaced method
 * groups (catalog, cart, orders, payments, …) each map to a real route on the
 * NestJS API. The API mounts every route under the global `/api` prefix
 * (`apps/api/src/main.ts`), so callers pass `baseUrl` as the origin (e.g.
 * `https://api.optex.co.ke`) and this client appends `/api/...` itself.
 *
 * Auth: every request awaits `getAccessToken()` and, when it yields a token,
 * attaches it as `Authorization: Bearer <token>`. Public routes simply work
 * without a token. Errors are normalized into `ApiError` from the API's error
 * envelope (`apps/api/src/common/all-exceptions.filter.ts`).
 *
 * Runtime: relies only on the global `fetch`, `FormData`, and `URLSearchParams`
 * (Next.js 14 / Node 18+ / modern browsers) — no runtime dependencies.
 */

import {
  createBookingOptionsApi,
  createClinicApi,
  createClinicSettingsApi,
  createConsentsApi,
  createIssuedPrescriptionsApi,
  type BookingOptionsApi,
  type ClinicApi,
  type ClinicSettingsApi,
  type ConsentsApi,
  type IssuedPrescriptionsApi,
} from './clinic';
import type {
  AdminCustomersQuery,
  AdminPrescriptionPage,
  AdminPromoCodesQuery,
  AdminReviewsQuery,
  AppointmentSettings,
  CancellationReason,
  CancellationReasonCode,
  CancellationReasonsQuery,
  CancellationReasonsReport,
  Customer360,
  CustomerNote,
  LowStockItem,
  LowStockQuery,
  LowStockSettings,
  PaginatedList,
  SetReorderPointInput,
  UpdateAppointmentSettingsInput,
} from './admin-ops';
import type {
  MarkCodCollectedInput,
  MockCompletePaymentInput,
  MockCompletePaymentResult,
  AdminOrdersExportQuery,
  AdminPaymentsExportQuery,
  PaymentsConfig,
  ResolvePaymentAttentionInput,
  ResolvePaymentAttentionResult,
  AdminEyeRecord,
  UpdateEyeRecordStatusInput,
  EyeRecordQuery,
  EyeRecord,
  CreateEyeRecordInput,
  AddCartItemInput,
  Address,
  AdminAppointmentQuery,
  AdminCustomer,
  AdminReview,
  AdminStaff,
  AdminAuditLogQuery,
  AuditLogEntry,
  PaginatedAuditLog,
  AgingSerial,
  Adjustment,
  AdjustmentReason,
  CreateAdjustmentInput,
  CreateGrnInput,
  CreateSupplierInput,
  DispatchTransferInput,
  Grn,
  AdminInventoryQuery,
  InventoryReconciliationResponse,
  InventoryResponse,
  InventorySerial,
  SerialHistory,
  ScanStockCountInput,
  SetCustomerStatusInput,
  StockCount,
  Supplier,
  Transfer,
  ReceiveTransferInput,
  UpdateSupplierInput,
  AuthResult,
  AuthUser,
  CurrentUser,
  ForgotPasswordInput,
  LoginInput,
  RefreshInput,
  ResetPasswordInput,
  SignupInput,
  AdminListOrdersQuery,
  AdminListPaymentsQuery,
  AdminOrderCancelInput,
  AdminOrderDetail,
  AdminOrderStatusInput,
  AdminOrderSummary,
  AdminPayment,
  AnalyticsQuery,
  AnalyticsResponse,
  ApiErrorBody,
  Appointment,
  ApplyPromoInput,
  Branch,
  Cart,
  ReorderResult,
  Category,
  CheckoutInput,
  CheckoutResult,
  ContactInput,
  ContactResult,
  CreateAddressInput,
  CreateAppointmentInput,
  CreateBranchInput,
  CreateProductInput,
  CreatePromoBannerInput,
  CreatePromoCodeInput,
  CreateReviewInput,
  DashboardQuery,
  DashboardResponse,
  DeletionResult,
  ListOrdersQuery,
  MeProfile,
  MpesaQueryInput,
  MpesaStatus,
  MpesaStkPushInput,
  MpesaStkPushResult,
  NotificationItem,
  NotificationQuery,
  OrderDetail,
  OrderSummary,
  OrderTracking,
  Paginated,
  PaginatedNotifications,
  PaginatedOrders,
  PaginatedPayments,
  PesapalInitiateInput,
  PesapalInitiateResult,
  PesapalStatus,
  PesapalStatusQuery,
  Prescription,
  PrescriptionQuery,
  Product,
  ProductDeactivationResult,
  ProductImageUploadResult,
  ProductQuery,
  AdminProductQuery,
  ProductReviews,
  ProductSearchQuery,
  PromoBanner,
  PromoCode,
  PromoValidationResult,
  LinkPaymentInput,
  ReconcilePaymentInput,
  ReconcileResult,
  RescheduleAppointmentInput,
  Review,
  Role,
  AdminAppointment,
  SignedDownloadUrl,
  UpdatePrescriptionStatusInput,
  Slots,
  SlotsQuery,
  UpdateAddressInput,
  UpdateAppointmentInput,
  UpdateBranchInput,
  UpdateCartItemInput,
  UpdateCartItemLensInput,
  UpdateMeInput,
  UpdateProductInput,
  UpdatePromoBannerInput,
  UpdatePromoCodeInput,
  UpdateReviewInput,
  UploadPrescriptionFields,
  ValidatePromoInput,
  AdminCancellationRequest,
  CancellationStatus,
  PaymentsNeedingAttention,
  WishlistItem,
  CreateStaffInput,
  UpdateStaffInput,
  SetStaffStatusInput,
} from './types';
import {
  createAdminDeliveryApi,
  createAdminLensOptionsApi,
  createLensesApi,
  type AdminDeliveryApi,
  type AdminLensOptionsApi,
  type LensesApi,
} from './lenses';
// SPEC-12 F
import {
  createAdminDeliveryZonesApi,
  createDeliveryApi,
  type AdminDeliveryZonesApi,
  type DeliveryApi,
} from './delivery-zones';
import {
  createAdminClosuresApi,
  createAdminContentBlocksApi,
  createContentApi,
  type AdminClosuresApi,
  type AdminContentBlocksApi,
  type ContentApi,
} from './content-closures';
import type {
  BranchReportQuery,
  BranchReportResponse,
  ProductReportQuery,
  ProductReportResponse,
} from './reports-types';
import { createOpsApi, type OpsApi } from './ops';
// SPEC-12 C
import { createFinanceApi, type FinanceApi } from './finance';
// SPEC-12 E
import {
  createAdminNotificationTemplatesApi,
  createAdminPushBroadcastsApi,
  type AdminNotificationTemplatesApi,
  type AdminPushBroadcastsApi,
} from './messaging';
// SPEC-12 D
import {
  createAdminNewsletterApi,
  createAdminSupportContactApi,
  createAdminTestimonialsApi,
  createEngagementApi,
  type AdminNewsletterApi,
  type AdminSupportContactApi,
  type AdminTestimonialsApi,
  type EngagementApi,
} from './engagement';
// end SPEC-12 D
// SPEC-12 B
import { createDataToolsApi, type DataToolsApi } from './data-tools';

// ─────────────────────────────────────────────────────────────────────────────
// Errors
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Thrown on any non-2xx API response. Carries the normalized fields from the
 * API error envelope so callers can branch on `status` / `code` and surface
 * `message` to the user. `requestId` is handy for correlating with API logs.
 */
export class ApiError extends Error {
  /** HTTP status code (e.g. 401, 404, 422, 500). */
  readonly status: number;
  /** Machine code from the envelope (e.g. `NOT_FOUND`, `UNAUTHORIZED`). */
  readonly code: string;
  /** Request correlation id, when the API supplied one. */
  readonly requestId?: string;
  /** The full parsed error body, when the response was JSON. */
  readonly body?: ApiErrorBody;

  constructor(args: {
    status: number;
    code: string;
    message: string;
    requestId?: string;
    body?: ApiErrorBody;
  }) {
    super(args.message);
    this.name = 'ApiError';
    this.status = args.status;
    this.code = args.code;
    this.requestId = args.requestId;
    this.body = args.body;
    // Restore the prototype chain for instanceof across transpile targets.
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Factory options + internals
// ─────────────────────────────────────────────────────────────────────────────

/** Resolves to a token (sync or async), or nothing for anonymous calls. */
export type GetAccessToken = () => string | null | undefined | Promise<string | null | undefined>;

export interface CreateApiClientOptions {
  /**
   * API origin WITHOUT the `/api` prefix, e.g. `https://api.optex.co.ke` or
   * `http://localhost:1111`. A trailing slash is tolerated. The `/api` prefix
   * is appended by the client.
   */
  baseUrl: string;
  /**
   * Supplies the Supabase access token to attach as a Bearer token. Awaited on
   * every request. Return `null`/`undefined` (or omit the option entirely) for
   * public, unauthenticated calls.
   */
  getAccessToken?: GetAccessToken;
  /**
   * Optional `fetch` override (e.g. to inject Next.js caching options or a
   * custom agent in tests). Defaults to the global `fetch`.
   */
  fetch?: typeof fetch;
  /** Optional default headers merged into every request. */
  defaultHeaders?: Record<string, string>;
  /**
   * Called when an authenticated request (one that actually attached a
   * bearer token) comes back 401 — a session whose token is stale, revoked,
   * or references a deleted user. Never fires for anonymous calls or a
   * failed login (no token was sent, so there's no session to invalidate).
   * The original `ApiError` is still thrown after this runs; callers use it
   * to sign the user out and redirect to login instead of leaving the UI
   * "logged in" while every request silently 401s.
   */
  onUnauthorized?: () => void;
}

/** Query value types accepted by the param serializer. */
type QueryValue = string | number | boolean | null | undefined;
type QueryParams = Record<string, QueryValue>;

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** JSON-serialized as the request body (skipped when `form` is set). */
  body?: unknown;
  /** Multipart body for uploads. When set, no JSON content-type is added. */
  form?: FormData;
  /** Query params; `undefined`/`null` entries are dropped. */
  query?: QueryParams;
  /** Per-request fetch options passthrough (e.g. `signal`, Next `cache`). */
  init?: RequestInit;
  /** `text` returns the raw body (e.g. CSV exports) instead of parsing JSON. */
  responseType?: 'json' | 'text';
}

/** Serialize a query object into a `?a=1&b=2` string (empty when no params). */
function serializeQuery(query?: QueryParams): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    params.append(key, String(value));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

const REQUEST_TIMEOUT_MS = 20_000;
/** A 10 MB photo of a prescription over a slow phone connection. */
const UPLOAD_TIMEOUT_MS = 120_000;

/** Settles as `work` does, or fails as soon as `signal` is aborted. */
async function unlessAborted<T>(work: T | Promise<T>, signal: AbortSignal): Promise<T> {
  let stop = () => {};
  const aborted = new Promise<never>((_, reject) => {
    stop = () => reject(new Error('aborted'));
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
  try {
    return await Promise.race([work, aborted]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

/** Extract a normalized `ApiError` from a non-2xx response. */
async function toApiError(response: Response): Promise<ApiError> {
  let body: ApiErrorBody | undefined;
  let message = response.statusText || `Request failed (${response.status})`;
  let code = `HTTP_${response.status}`;

  try {
    const parsed = (await response.json()) as Partial<ApiErrorBody>;
    if (parsed && typeof parsed === 'object') {
      body = parsed as ApiErrorBody;
      if (typeof parsed.code === 'string') code = parsed.code;
      if (parsed.message !== undefined) {
        message = Array.isArray(parsed.message)
          ? parsed.message.join(', ')
          : String(parsed.message);
      } else if (typeof parsed.error === 'string') {
        message = parsed.error;
      }
    }
  } catch {
    // Non-JSON error body (e.g. a proxy 502). Fall back to status text.
  }

  return new ApiError({
    status: response.status,
    code,
    message,
    requestId: body?.requestId,
    body,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Client
// ─────────────────────────────────────────────────────────────────────────────

export interface ApiClient {
  /** Low-level request helper, exposed for routes not yet wrapped above. */
  request: <T>(path: string, options?: RequestOptions) => Promise<T>;
  auth: AuthApi;
  catalog: CatalogApi;
  cart: CartApi;
  orders: OrdersApi;
  payments: PaymentsApi;
  appointments: AppointmentsApi;
  prescriptions: PrescriptionsApi;
  eyeRecords: EyeRecordsApi;
  addresses: AddressesApi;
  wishlist: WishlistApi;
  notifications: NotificationsApi;
  reviews: ReviewsApi;
  promotions: PromotionsApi;
  branches: BranchesApi;
  account: AccountApi;
  contact: ContactApi;
  admin: AdminApi;
  /** Lens configurator options + delivery settings (public). */
  lenses: LensesApi;
  /** CR-01 R5: optometrist clinic (staff). */
  clinic: ClinicApi;
  /** CR-01 R5: the customer's issued e-prescriptions. */
  issuedPrescriptions: IssuedPrescriptionsApi;
  /** Wave 4 ops & finance: refunds, purchase orders, weekly digest setting. */
  ops: OpsApi;
  // SPEC-12 B
  /** Admin data tools: CSV exports, product CSV import. */
  dataTools: DataToolsApi;
  /** Wave 4: editable policy text (public read). */
  content: ContentApi;
  /** R5 follow-ups: consultation types, optometrist patterns and leave (`clinic.manage`). */
  clinicSettings: ClinicSettingsApi;
  /** R5 follow-ups: public booking options (consultation types, optometrists). */
  bookingOptions: BookingOptionsApi;
  /** R5 follow-ups: the customer's health-data consent. */
  consents: ConsentsApi;
  // SPEC-12 C
  /** Branch costs, branch P&L (`finance.costs`) and clinic utilisation (`reports.read`). */
  finance: FinanceApi;
  // SPEC-12 D
  /** Testimonials, newsletter sign-up/unsubscribe, support contact (public). */
  engagement: EngagementApi;
  // end SPEC-12 D
  // SPEC-12 F
  /** Delivery zones and pickup stations offered at checkout (public). */
  delivery: DeliveryApi;
}

export function createApiClient(options: CreateApiClientOptions): ApiClient {
  const { getAccessToken, defaultHeaders, onUnauthorized } = options;
  const doFetch = options.fetch ?? globalThis.fetch;
  if (typeof doFetch !== 'function') {
    throw new Error(
      '@optex/api-client: no global fetch available. Pass `fetch` in options or run on Node 18+/a modern browser.',
    );
  }

  // M-6 FIX: validate baseUrl is a real URL before using it to prevent XSS via
  // javascript: or data: URIs being used as a request origin.
  let parsedBase: URL;
  try {
    parsedBase = new URL(options.baseUrl);
  } catch {
    throw new Error(
      `@optex/api-client: baseUrl must be a valid URL, got: ${JSON.stringify(options.baseUrl)}`,
    );
  }
  if (parsedBase.protocol !== 'http:' && parsedBase.protocol !== 'https:') {
    throw new Error(
      `@optex/api-client: baseUrl must use http or https, got: ${parsedBase.protocol}`,
    );
  }
  const origin = options.baseUrl.replace(/\/+$/, '');
  const apiBase = `${origin}/api`;

  /**
   * The whole request, from the session token to the last byte of the answer,
   * must finish within the limit. It used to cover only the wait for the
   * headers: a session refresh that hung, or an answer that stopped halfway,
   * left a page loading for ever.
   */
  async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(),
      opts.form === undefined ? REQUEST_TIMEOUT_MS : UPLOAD_TIMEOUT_MS,
    );
    const externalSignal = opts.init?.signal;
    const abortFromCaller = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', abortFromCaller, { once: true });
    }

    try {
      return await send<T>(path, opts, controller.signal);
    } catch (error) {
      // The server's own verdict stands, however late.
      if (error instanceof ApiError || !controller.signal.aborted) throw error;
      throw new Error(
        externalSignal?.aborted
          ? 'Request was cancelled.'
          : 'The request timed out. Please check your connection and try again.',
      );
    } finally {
      clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', abortFromCaller);
    }
  }

  async function send<T>(path: string, opts: RequestOptions, signal: AbortSignal): Promise<T> {
    const { method = 'GET', body, form, query, init, responseType = 'json' } = opts;

    const headers = new Headers(defaultHeaders);
    if (init?.headers) {
      new Headers(init.headers).forEach((v, k) => headers.set(k, v));
    }
    headers.set(
      'Accept',
      responseType === 'text' ? 'text/csv, text/plain, */*' : 'application/json',
    );

    // Attach the bearer token when one is available. Tracked separately so a
    // 401 can be told apart from a public call and from a failed login (no
    // token was ever sent in either of those, so there's no session to kill).
    let hasToken = false;
    if (getAccessToken) {
      const token = await unlessAborted(getAccessToken(), signal);
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
        hasToken = true;
      }
    }

    // Body handling: FormData uploads must NOT set a JSON content-type — the
    // runtime sets the multipart boundary itself.
    let payload: BodyInit | undefined;
    if (form !== undefined) {
      payload = form;
    } else if (body !== undefined) {
      headers.set('Content-Type', 'application/json');
      payload = JSON.stringify(body);
    }

    const url = `${apiBase}${path}${serializeQuery(query)}`;
    const response = await doFetch(url, {
      ...init,
      method,
      headers,
      body: payload,
      signal,
    });

    if (!response.ok) {
      const apiError = await toApiError(response);
      if (apiError.status === 401 && hasToken) {
        try {
          onUnauthorized?.();
        } catch {
          // Never let a misbehaving handler mask the original API error.
        }
      }
      throw apiError;
    }

    // 204 No Content (e.g. DELETE /branches/:id) — nothing to parse.
    if (response.status === 204) {
      return undefined as T;
    }

    const text = await response.text();
    if (responseType === 'text') return text as T;
    if (!text) return undefined as T;
    return JSON.parse(text) as T;
  }

  // ── auth ─────────────────────────────────────────────────────────────────
  const auth: AuthApi = {
    login: (input) => request<AuthResult>('/auth/login', { method: 'POST', body: input }),
    signup: (input) => request<AuthResult>('/auth/signup', { method: 'POST', body: input }),
    refresh: (input) => request<AuthResult>('/auth/refresh', { method: 'POST', body: input }),
    logout: () => request<void>('/auth/logout', { method: 'POST' }),
    me: () => request<CurrentUser>('/auth/me'),
    forgotPassword: (input) =>
      request<{ message: string }>('/auth/forgot-password', { method: 'POST', body: input }),
    // Bearer token comes from the client's normal getAccessToken() flow, same
    // as logout()/me() — no special-casing needed. The caller reached this page
    // via a reset-link redirect, which the browser Supabase client's own
    // detectSessionInUrl already turned into the ambient session by the time
    // this runs, so getAccessToken() returns the recovery token automatically.
    resetPassword: (input) =>
      request<void>('/auth/reset-password', { method: 'POST', body: input }),
  };

  // ── catalog ────────────────────────────────────────────────────────────────
  const catalog: CatalogApi = {
    listProducts: (query) =>
      request<Paginated<Product>>('/products', { query: query as QueryParams }),
    searchProducts: (query) =>
      request<Paginated<Product>>('/products/search', {
        query: query as unknown as QueryParams,
      }),
    getProduct: (slug) => request<Product>(`/products/${encodeURIComponent(slug)}`),
    getRelatedProducts: (id) => request<Product[]>(`/products/${encodeURIComponent(id)}/related`),
    listCategories: (opts) =>
      request<Category[]>('/categories', {
        query: opts?.inUse ? { inUse: 'true' } : undefined,
      }),
    getCategory: (slug) => request<Category>(`/categories/${encodeURIComponent(slug)}`),
  };

  // ── cart ─────────────────────────────────────────────────────────────────
  const cart: CartApi = {
    get: () => request<Cart>('/cart'),
    addItem: (input, requestId) =>
      request<Cart>('/cart/items', { method: 'POST', body: input, query: { requestId } }),
    updateItem: (itemId, input) =>
      request<Cart>(`/cart/items/${encodeURIComponent(itemId)}`, {
        method: 'PATCH',
        body: input,
      }),
    removeItem: (itemId) =>
      request<Cart>(`/cart/items/${encodeURIComponent(itemId)}`, {
        method: 'DELETE',
      }),
    updateItemLens: (itemId, input) =>
      request<Cart>(`/cart/items/${encodeURIComponent(itemId)}/lens`, {
        method: 'PATCH',
        body: input,
      }),
    applyPromo: (input) => request<Cart>('/cart/apply-promo', { method: 'POST', body: input }),
    clearPromo: () => request<Cart>('/cart/promo', { method: 'DELETE' }),
  };

  // ── orders ───────────────────────────────────────────────────────────────
  const orders: OrdersApi = {
    checkout: (input) => request<CheckoutResult>('/checkout', { method: 'POST', body: input }),
    list: (query) =>
      request<PaginatedOrders<OrderSummary>>('/orders', {
        query: query as QueryParams,
      }),
    get: (id) => request<OrderDetail>(`/orders/${encodeURIComponent(id)}`),
    tracking: (id) => request<OrderTracking>(`/orders/${encodeURIComponent(id)}/tracking`),
    cancellationStatus: (id) =>
      request<CancellationStatus>(`/orders/${encodeURIComponent(id)}/cancellation`),
    requestCancellation: (id, reason, reasonCode) =>
      request<{ id: string; status: string; createdAt: string; message: string }>(
        `/orders/${encodeURIComponent(id)}/cancellation`,
        { method: 'POST', body: reasonCode ? { reason, reasonCode } : { reason } },
      ),
    cancellationReasons: () => request<CancellationReason[]>('/cancellation-reasons'),
    reorder: (id, requestId) =>
      request<ReorderResult>(`/orders/${encodeURIComponent(id)}/reorder`, {
        method: 'POST',
        query: { requestId },
      }),
  };

  // ── payments ───────────────────────────────────────────────────────────────
  const payments: PaymentsApi = {
    config: () => request<PaymentsConfig>('/payments/config'),
    mockComplete: (input) =>
      request<MockCompletePaymentResult>('/payments/mock/complete', {
        method: 'POST',
        body: input,
      }),
    mpesaStkPush: (input) =>
      request<MpesaStkPushResult>('/payments/mpesa/stk-push', {
        method: 'POST',
        body: input,
      }),
    mpesaQuery: (input) =>
      request<MpesaStatus>('/payments/mpesa/query', {
        method: 'POST',
        body: input,
      }),
    pesapalInitiate: (input) =>
      request<PesapalInitiateResult>('/payments/pesapal/initiate', {
        method: 'POST',
        body: input,
      }),
    pesapalStatus: (query) =>
      request<PesapalStatus>('/payments/pesapal/status', {
        query: query as unknown as QueryParams,
      }),
  };

  // ── appointments ─────────────────────────────────────────────────────────
  const appointments: AppointmentsApi = {
    slots: (query) =>
      request<Slots>('/appointments/slots', {
        query: query as unknown as QueryParams,
      }),
    create: (input) => request<Appointment>('/appointments', { method: 'POST', body: input }),
    listMine: () => request<Appointment[]>('/appointments'),
    cancel: (id) =>
      request<Appointment>(`/appointments/${encodeURIComponent(id)}/cancel`, {
        method: 'PATCH',
      }),
    reschedule: (id, input) =>
      request<Appointment>(`/appointments/${encodeURIComponent(id)}/reschedule`, {
        method: 'PATCH',
        body: input,
      }),
  };

  // ── prescriptions ──────────────────────────────────────────────────────────
  // ── eye records ──────────────────────────────────────────────────────────
  const eyeRecords: EyeRecordsApi = {
    create: (input) => request<EyeRecord>('/eye-records', { method: 'POST', body: input }),
    listMine: () => request<EyeRecord[]>('/eye-records'),
  };

  const prescriptions: PrescriptionsApi = {
    upload: (file, fields, requestId) => {
      const form = new FormData();
      form.append('file', file);
      if (fields) {
        for (const [key, value] of Object.entries(fields)) {
          if (value !== undefined && value !== null) {
            form.append(key, String(value));
          }
        }
      }
      return request<Prescription>('/prescriptions/upload', {
        method: 'POST',
        form,
        query: { requestId },
      });
    },
    listMine: () => request<Prescription[]>('/prescriptions'),
    download: (id) =>
      request<SignedDownloadUrl>(`/prescriptions/${encodeURIComponent(id)}/download`),
  };

  // ── addresses ────────────────────────────────────────────────────────────
  const addresses: AddressesApi = {
    listMine: () => request<Address[]>('/addresses'),
    create: (input) => request<Address>('/addresses', { method: 'POST', body: input }),
    update: (id, input) =>
      request<Address>(`/addresses/${encodeURIComponent(id)}`, { method: 'PATCH', body: input }),
    remove: (id) =>
      request<{ id: string }>(`/addresses/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    setDefault: (id) =>
      request<Address>(`/addresses/${encodeURIComponent(id)}/default`, { method: 'POST' }),
  };

  // ── wishlist ─────────────────────────────────────────────────────────────
  const wishlist: WishlistApi = {
    list: () => request<WishlistItem[]>('/wishlist'),
    add: (productId) =>
      request<{ productId: string }>(`/wishlist/${encodeURIComponent(productId)}`, {
        method: 'POST',
      }),
    remove: (productId) =>
      request<{ productId: string }>(`/wishlist/${encodeURIComponent(productId)}`, {
        method: 'DELETE',
      }),
  };

  // ── notifications ────────────────────────────────────────────────────────
  const notifications: NotificationsApi = {
    list: (query) =>
      request<PaginatedNotifications>('/notifications', { query: query as QueryParams }),
    unreadCount: () => request<{ count: number }>('/notifications/unread-count'),
    markRead: (id) =>
      request<NotificationItem>(`/notifications/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
      }),
    markAllRead: () => request<{ count: number }>('/notifications/read-all', { method: 'POST' }),
  };

  // ── reviews ──────────────────────────────────────────────────────────────
  const reviews: ReviewsApi = {
    listForProduct: (productId) =>
      request<ProductReviews>(`/products/${encodeURIComponent(productId)}/reviews`),
    create: (productId, input) =>
      request<Review>(`/products/${encodeURIComponent(productId)}/reviews`, {
        method: 'POST',
        body: input,
      }),
  };

  // ── promotions ─────────────────────────────────────────────────────────────
  const promotions: PromotionsApi = {
    /** `GET /banners` — public, no auth required. */
    listActiveBanners: () => request<PromoBanner[]>('/banners'),
    validate: (input) =>
      request<PromoValidationResult>('/promo/validate', {
        method: 'POST',
        body: input,
      }),
  };

  // ── branches ───────────────────────────────────────────────────────────────
  const branches: BranchesApi = {
    list: (q) => request<Branch[]>('/branches', { query: q ? { q } : undefined }),
    get: (id) => request<Branch>(`/branches/${encodeURIComponent(id)}`),
  };

  // ── account ──────────────────────────────────────────────────────────────
  const account: AccountApi = {
    me: () => request<MeProfile>('/me'),
    updateMe: (input) => request<MeProfile>('/me', { method: 'PATCH', body: input }),
    deleteMe: () => request<void>('/me/delete', { method: 'POST', body: { confirm: true } }),
  };

  // ── contact ──────────────────────────────────────────────────────────────
  const contact: ContactApi = {
    submit: (input) => request<ContactResult>('/contact', { method: 'POST', body: input }),
  };

  // ── admin ──────────────────────────────────────────────────────────────────
  const admin: AdminApi = {
    lensOptions: createAdminLensOptionsApi(request),
    delivery: createAdminDeliveryApi(request),
    // SPEC-12 F
    deliveryZones: createAdminDeliveryZonesApi(request),
    closures: createAdminClosuresApi(request),
    contentBlocks: createAdminContentBlocksApi(request),
    // SPEC-12 E
    notificationTemplates: createAdminNotificationTemplatesApi(request),
    pushBroadcasts: createAdminPushBroadcastsApi(request),
    // SPEC-12 D
    testimonials: createAdminTestimonialsApi(request),
    newsletter: createAdminNewsletterApi(request),
    supportContact: createAdminSupportContactApi(request),
    // end SPEC-12 D
    orders: {
      list: (query) =>
        request<PaginatedOrders<AdminOrderSummary>>('/admin/orders', {
          query: query as QueryParams,
        }),
      get: (id) => request<AdminOrderDetail>(`/admin/orders/${encodeURIComponent(id)}`),
      markCodCollected: (id, input) =>
        request<OrderDetail>(`/admin/orders/${encodeURIComponent(id)}/cod-collected`, {
          method: 'POST',
          body: input ?? {},
        }),
      exportCsv: (query) =>
        request<string>('/admin/orders/export', {
          query: query as QueryParams | undefined,
          responseType: 'text',
        }),
      updateStatus: (id, input) =>
        request<OrderDetail>(`/admin/orders/${encodeURIComponent(id)}/status`, {
          method: 'PATCH',
          body: input,
        }),
      cancel: (id, input) =>
        request<{ id: string; status: string }>(`/admin/orders/${encodeURIComponent(id)}/cancel`, {
          method: 'PATCH',
          body: input ?? {},
        }),
    },
    cancellations: {
      list: (status) =>
        request<AdminCancellationRequest[]>('/admin/cancellations', {
          query: status ? { status } : undefined,
        }),
      pendingCount: () => request<{ count: number }>('/admin/cancellations/pending-count'),
      approve: (id, acknowledgePaid = false) =>
        request<{ id: string; status: string; orderStatus: string }>(
          `/admin/cancellations/${encodeURIComponent(id)}/approve`,
          { method: 'PATCH', body: { acknowledgePaid } },
        ),
      decline: (id, reason) =>
        request<{ id: string; status: string }>(
          `/admin/cancellations/${encodeURIComponent(id)}/decline`,
          { method: 'PATCH', body: { reason } },
        ),
    },
    payments: {
      needingAttention: () => request<PaymentsNeedingAttention>('/admin/payments/attention'),
      resolveAttention: (input) =>
        request<ResolvePaymentAttentionResult>('/admin/payments/attention/resolve', {
          method: 'POST',
          body: input,
        }),
      exportCsv: (query) =>
        request<string>('/admin/payments/export', {
          query: query as QueryParams | undefined,
          responseType: 'text',
        }),
      list: (query) =>
        request<PaginatedPayments<AdminPayment>>('/admin/payments', {
          query: query as QueryParams,
        }),
      reconcile: (id, input) =>
        request<ReconcileResult>(`/admin/payments/${encodeURIComponent(id)}/reconcile`, {
          method: 'POST',
          body: input,
        }),
      link: (id, input) =>
        request<ReconcileResult>(`/admin/payments/${encodeURIComponent(id)}/link`, {
          method: 'POST',
          body: input,
        }),
    },
    // Admin product writes live on the catalog controller (gated by
    // @Roles('super_admin')) — there is no `/admin/products` route.
    products: {
      listAll: (query) =>
        request<Paginated<Product>>('/products/admin/all', {
          query: query as QueryParams | undefined,
        }),
      create: (input) => request<Product>('/products', { method: 'POST', body: input }),
      update: (id, input) =>
        request<Product>(`/products/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: input,
        }),
      remove: (id) =>
        request<ProductDeactivationResult>(`/products/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }),
      uploadImage: (id, file) => {
        const form = new FormData();
        form.append('file', file);
        return request<ProductImageUploadResult>(`/products/${encodeURIComponent(id)}/images`, {
          method: 'POST',
          form,
        });
      },
    },
    promos: {
      list: (query) =>
        request<PaginatedList<PromoCode>>('/admin/promo-codes', {
          query: query as QueryParams | undefined,
        }),
      create: (input) => request<PromoCode>('/admin/promo-codes', { method: 'POST', body: input }),
      update: (id, input) =>
        request<PromoCode>(`/admin/promo-codes/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: input,
        }),
      remove: (id) =>
        request<DeletionResult>(`/admin/promo-codes/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }),
    },
    banners: {
      list: () => request<PromoBanner[]>('/admin/promo-banners'),
      create: (input) =>
        request<PromoBanner>('/admin/promo-banners', {
          method: 'POST',
          body: input,
        }),
      update: (id, input) =>
        request<PromoBanner>(`/admin/promo-banners/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: input,
        }),
      remove: (id) =>
        request<DeletionResult>(`/admin/promo-banners/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }),
      uploadImage: (file: Blob) => {
        const form = new FormData();
        form.append('file', file);
        return request<{ url: string }>('/admin/promo-banners/upload', {
          method: 'POST',
          form,
        });
      },
    },
    branches: {
      listAll: (q) => request<Branch[]>('/branches/admin/all', { query: q ? { q } : undefined }),
      create: (input) => request<Branch>('/branches', { method: 'POST', body: input }),
      update: (id, input) =>
        request<Branch>(`/branches/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: input,
        }),
      remove: (id) =>
        request<void>(`/branches/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }),
    },
    reviews: {
      list: (query) =>
        request<PaginatedList<AdminReview>>('/admin/reviews', {
          query: query as QueryParams | undefined,
        }),
      moderate: (id, input) =>
        request<Review>(`/admin/reviews/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: input,
        }),
    },
    appointments: {
      list: (query) =>
        request<PaginatedList<AdminAppointment>>('/admin/appointments', {
          query: query as QueryParams,
        }),
      update: (id, input) =>
        request<Appointment>(`/admin/appointments/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: input,
        }),
    },
    eyeRecords: {
      list: (query) =>
        request<AdminEyeRecord[]>('/admin/eye-records', {
          query: query as QueryParams | undefined,
        }),
      get: (id) => request<AdminEyeRecord>(`/admin/eye-records/${encodeURIComponent(id)}`),
      updateStatus: (id, input) =>
        request<AdminEyeRecord>(`/admin/eye-records/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: input,
        }),
    },
    prescriptions: {
      list: (query) =>
        request<AdminPrescriptionPage>('/admin/prescriptions', {
          query: query as QueryParams | undefined,
        }),
      download: (id) =>
        request<SignedDownloadUrl>(`/admin/prescriptions/${encodeURIComponent(id)}/download`),
      updateStatus: (id, input) =>
        request<Prescription>(`/admin/prescriptions/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: input,
        }),
    },
    customers: {
      list: (query) =>
        request<PaginatedList<AdminCustomer>>('/admin/customers', {
          query: query as QueryParams | undefined,
        }),
      overview: (id) => request<Customer360>(`/admin/customers/${encodeURIComponent(id)}/overview`),
      addNote: (id, body) =>
        request<CustomerNote>(`/admin/customers/${encodeURIComponent(id)}/notes`, {
          method: 'POST',
          body: { body },
        }),
      setStatus: (id, input) =>
        request<AdminCustomer>(`/admin/customers/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: input,
        }),
    },
    staff: {
      list: () => request<AdminStaff[]>('/admin/staff'),
      listRoles: () => request<Role[]>('/admin/staff/roles'),
      create: (input) => request<AdminStaff>('/admin/staff', { method: 'POST', body: input }),
      update: (id, input) =>
        request<AdminStaff>(`/admin/staff/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: input,
        }),
      setStatus: (id, input) =>
        request<AdminStaff>(`/admin/staff/${encodeURIComponent(id)}/status`, {
          method: 'PATCH',
          body: input,
        }),
    },
    auditLog: {
      list: (query) =>
        request<PaginatedAuditLog>('/admin/audit-log', { query: query as QueryParams }),
    },
    inventory: {
      list: (query) =>
        request<InventoryResponse>('/admin/inventory', { query: query as QueryParams }),
      reconciliation: () =>
        request<InventoryReconciliationResponse>('/admin/inventory/reconciliation'),
      serials: (query) =>
        request<InventorySerial[]>('/admin/inventory/serials', {
          query: query as QueryParams,
        }),
      serialHistory: (id) =>
        request<SerialHistory>(`/admin/inventory/serials/${encodeURIComponent(id)}/history`),
      aging: (minimumDays) =>
        request<AgingSerial[]>('/admin/inventory/aging', {
          query: minimumDays === undefined ? undefined : { minimumDays },
        }),
    },
    suppliers: {
      list: (activeOnly) =>
        request<Supplier[]>('/admin/suppliers', {
          query: activeOnly === undefined ? undefined : { activeOnly },
        }),
      get: (id) => request<Supplier>(`/admin/suppliers/${encodeURIComponent(id)}`),
      create: (input) => request<Supplier>('/admin/suppliers', { method: 'POST', body: input }),
      update: (id, input) =>
        request<Supplier>(`/admin/suppliers/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: input,
        }),
    },
    grn: {
      list: (query) => request<Grn[]>('/admin/grn', { query: query as QueryParams }),
      get: (id) => request<Grn>(`/admin/grn/${encodeURIComponent(id)}`),
      create: (input) => request<Grn>('/admin/grn', { method: 'POST', body: input }),
      replaceItems: (id, items) =>
        request<Grn>(`/admin/grn/${encodeURIComponent(id)}/items`, {
          method: 'PATCH',
          body: { items },
        }),
      post: (id, input) =>
        request<Grn>(`/admin/grn/${encodeURIComponent(id)}/post`, { method: 'POST', body: input }),
    },
    transfers: {
      list: (query) => request<Transfer[]>('/admin/transfers', { query: query as QueryParams }),
      get: (id) => request<Transfer>(`/admin/transfers/${encodeURIComponent(id)}`),
      dispatch: (input) => request<Transfer>('/admin/transfers', { method: 'POST', body: input }),
      receive: (id, input) =>
        request<Transfer>(`/admin/transfers/${encodeURIComponent(id)}/receive`, {
          method: 'PATCH',
          body: input,
        }),
    },
    adjustments: {
      listReasons: () => request<AdjustmentReason[]>('/admin/adjustments/reasons'),
      list: (branchId) =>
        request<Adjustment[]>('/admin/adjustments', { query: branchId ? { branchId } : undefined }),
      get: (id) => request<Adjustment>(`/admin/adjustments/${encodeURIComponent(id)}`),
      create: (input) => request<Adjustment>('/admin/adjustments', { method: 'POST', body: input }),
    },
    stockCounts: {
      list: (query) =>
        request<StockCount[]>('/admin/stock-counts', { query: query as QueryParams }),
      get: (id) => request<StockCount>(`/admin/stock-counts/${encodeURIComponent(id)}`),
      start: (branch_id) =>
        request<StockCount>('/admin/stock-counts', { method: 'POST', body: { branch_id } }),
      scan: (id, input) =>
        request<StockCount>(`/admin/stock-counts/${encodeURIComponent(id)}/scan`, {
          method: 'PATCH',
          body: input,
        }),
      accept: (id) =>
        request<StockCount>(`/admin/stock-counts/${encodeURIComponent(id)}/accept`, {
          method: 'POST',
        }),
    },
    appointmentSettings: {
      list: () => request<AppointmentSettings[]>('/admin/appointment-settings'),
      get: (branchId) =>
        request<AppointmentSettings>(`/admin/appointment-settings/${encodeURIComponent(branchId)}`),
      update: (branchId, input) =>
        request<AppointmentSettings>(
          `/admin/appointment-settings/${encodeURIComponent(branchId)}`,
          { method: 'PUT', body: input },
        ),
    },
    lowStock: {
      list: (query) =>
        request<PaginatedList<LowStockItem>>('/admin/inventory/low-stock', {
          query: query as QueryParams | undefined,
        }),
      count: () => request<{ count: number }>('/admin/inventory/low-stock/count'),
      getSettings: () => request<LowStockSettings>('/admin/inventory/low-stock/settings'),
      updateSettings: (input) =>
        request<LowStockSettings>('/admin/inventory/low-stock/settings', {
          method: 'PUT',
          body: input,
        }),
      setReorderPoint: (input) =>
        request<LowStockItem[]>('/admin/inventory/reorder-point', { method: 'PUT', body: input }),
    },
    cancellationReasons: (query) =>
      request<CancellationReasonsReport>('/admin/analytics/cancellation-reasons', {
        query: query as QueryParams | undefined,
      }),
    dashboard: (query) =>
      request<DashboardResponse>('/admin/dashboard', {
        query: query as QueryParams | undefined,
      }),
    analytics: (query) =>
      request<AnalyticsResponse>('/admin/analytics', {
        query: query as QueryParams | undefined,
      }),
    reports: {
      products: (query) =>
        request<ProductReportResponse>('/admin/reports/products', {
          query: query as QueryParams | undefined,
        }),
      productsCsv: (query) =>
        request<string>('/admin/reports/products/export', {
          query: query as QueryParams | undefined,
          responseType: 'text',
        }),
      branches: (query) =>
        request<BranchReportResponse>('/admin/reports/branches', {
          query: query as QueryParams | undefined,
        }),
      branchesCsv: (query) =>
        request<string>('/admin/reports/branches/export', {
          query: query as QueryParams | undefined,
          responseType: 'text',
        }),
    },
  };

  return {
    request,
    auth,
    catalog,
    cart,
    orders,
    payments,
    appointments,
    prescriptions,
    eyeRecords,
    addresses,
    wishlist,
    notifications,
    reviews,
    promotions,
    branches,
    account,
    contact,
    admin,
    lenses: createLensesApi(request),
    clinic: createClinicApi(request),
    issuedPrescriptions: createIssuedPrescriptionsApi(request),
    ops: createOpsApi(request),
    // SPEC-12 B
    dataTools: createDataToolsApi(request),
    content: createContentApi(request),
    clinicSettings: createClinicSettingsApi(request),
    bookingOptions: createBookingOptionsApi(request),
    consents: createConsentsApi(request),
    // SPEC-12 C
    finance: createFinanceApi(request),
    // SPEC-12 D
    engagement: createEngagementApi(request),
    // end SPEC-12 D
    // SPEC-12 F
    delivery: createDeliveryApi(request),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Method-group interfaces (the client's public surface)
// ─────────────────────────────────────────────────────────────────────────────

/** API-proxied auth (`/auth/*`) — no direct Supabase calls from the frontend. */
export interface AuthApi {
  /** `POST /auth/login` */
  login: (input: LoginInput) => Promise<AuthResult>;
  /** `POST /auth/signup` */
  signup: (input: SignupInput) => Promise<AuthResult>;
  /** `POST /auth/refresh` */
  refresh: (input: RefreshInput) => Promise<AuthResult>;
  /** `POST /auth/logout` (requires a bearer token) */
  logout: () => Promise<void>;
  /** `GET /auth/me` (requires a bearer token) — branch and full permission set. */
  me: () => Promise<CurrentUser>;
  /**
   * `POST /auth/forgot-password` (audit F-22). Always resolves — the response
   * never reveals whether the email is registered, matching GoTrue's own
   * behaviour, which this proxies without changing.
   */
  forgotPassword: (input: ForgotPasswordInput) => Promise<{ message: string }>;
  /**
   * `POST /auth/reset-password` (audit F-22). Requires the caller to hold the
   * recovery session a reset-link redirect establishes — see the client's
   * `getAccessToken` wiring for how that token reaches this call.
   */
  resetPassword: (input: ResetPasswordInput) => Promise<void>;
}

/** Public catalog reads (`/products`, `/categories`). */
export interface CatalogApi {
  /** `GET /products` */
  listProducts: (query?: ProductQuery) => Promise<Paginated<Product>>;
  /** `GET /products/search` */
  searchProducts: (query: ProductSearchQuery) => Promise<Paginated<Product>>;
  /** `GET /products/:slug` */
  getProduct: (slug: string) => Promise<Product>;
  /** `GET /products/:id/related` */
  getRelatedProducts: (id: string) => Promise<Product[]>;
  /** `GET /categories` */
  /** `inUse: true` drops categories with no active product (shopper views). */
  listCategories: (opts?: { inUse?: boolean }) => Promise<Category[]>;
  /** `GET /categories/:slug` */
  getCategory: (slug: string) => Promise<Category>;
}

/** Authenticated server-side cart (`/cart`). */
export interface CartApi {
  /** `GET /cart` */
  get: () => Promise<Cart>;
  /**
   * `POST /cart/items`. With the same `requestId` on every try the add counts
   * once, also when the answer to an earlier try was lost.
   */
  addItem: (input: AddCartItemInput, requestId?: string) => Promise<Cart>;
  /** `PATCH /cart/items/:id` */
  updateItem: (itemId: string, input: UpdateCartItemInput) => Promise<Cart>;
  /** `DELETE /cart/items/:id` */
  removeItem: (itemId: string) => Promise<Cart>;
  /**
   * `PATCH /cart/items/:id/lens` — "Change lenses". Re-priced server-side;
   * 400 with a `LENS_*` / `PRESCRIPTION_*` code for a choice to fix.
   */
  updateItemLens: (itemId: string, input: UpdateCartItemLensInput) => Promise<Cart>;
  /** `POST /cart/apply-promo` */
  applyPromo: (input: ApplyPromoInput) => Promise<Cart>;
  /** `DELETE /cart/promo` */
  clearPromo: () => Promise<Cart>;
}

/** Authenticated checkout + order history (`/checkout`, `/orders`). */
export interface OrdersApi {
  /** `POST /checkout` */
  checkout: (input: CheckoutInput) => Promise<CheckoutResult>;
  /** `GET /orders` */
  list: (query?: ListOrdersQuery) => Promise<PaginatedOrders<OrderSummary>>;
  /** `GET /orders/:id` */
  get: (id: string) => Promise<OrderDetail>;
  /** `GET /orders/:id/tracking` */
  tracking: (id: string) => Promise<OrderTracking>;
  /** `GET /orders/:id/cancellation` — eligibility plus any open request. */
  cancellationStatus: (id: string) => Promise<CancellationStatus>;
  /** `POST /orders/:id/cancellation` — asks; does not cancel. */
  requestCancellation: (
    id: string,
    reason?: string,
    /** SPEC-06 R8: a customer-audience code from `CANCELLATION_REASONS`. */
    reasonCode?: CancellationReasonCode,
  ) => Promise<{ id: string; status: string; createdAt: string; message: string }>;
  /** `GET /cancellation-reasons` (public) — the fixed reason list. */
  cancellationReasons: () => Promise<CancellationReason[]>;
  /**
   * `POST /orders/:id/reorder` — "Buy again" (SPEC-06 R10). Adds the order's
   * still-available lines (same lens option) to the cart; reports the rest.
   * The same `requestId` on every try adds them once.
   */
  reorder: (id: string, requestId?: string) => Promise<ReorderResult>;
}

/** Authenticated payment rails (`/payments/...`). */
export interface PaymentsApi {
  /** `GET /payments/config` (public) — C2 payment mode for the test-payments banner. */
  config: () => Promise<PaymentsConfig>;
  /** `POST /payments/mock/complete` — C9 test payment screen; 404 unless PAYMENTS_MODE=mock. */
  mockComplete: (input: MockCompletePaymentInput) => Promise<MockCompletePaymentResult>;
  /** `POST /payments/mpesa/stk-push` */
  mpesaStkPush: (input: MpesaStkPushInput) => Promise<MpesaStkPushResult>;
  /** `POST /payments/mpesa/query` */
  mpesaQuery: (input: MpesaQueryInput) => Promise<MpesaStatus>;
  /** `POST /payments/pesapal/initiate` */
  pesapalInitiate: (input: PesapalInitiateInput) => Promise<PesapalInitiateResult>;
  /** `GET /payments/pesapal/status` */
  pesapalStatus: (query: PesapalStatusQuery) => Promise<PesapalStatus>;
}

/** Appointment booking (`/appointments/...`). `slots` is public. */
export interface AppointmentsApi {
  /** `GET /appointments/slots` (public) */
  slots: (query: SlotsQuery) => Promise<Slots>;
  /** `POST /appointments` */
  create: (input: CreateAppointmentInput) => Promise<Appointment>;
  /** `GET /appointments` */
  listMine: () => Promise<Appointment[]>;
  /** `PATCH /appointments/:id/cancel` */
  cancel: (id: string) => Promise<Appointment>;
  /** `PATCH /appointments/:id/reschedule` */
  reschedule: (id: string, input: RescheduleAppointmentInput) => Promise<Appointment>;
}

/** Customer prescriptions (`/prescriptions/...`). */
/** Clinical intake records (`/eye-records/...`). */
export interface EyeRecordsApi {
  /** `POST /eye-records` */
  create: (input: CreateEyeRecordInput) => Promise<EyeRecord>;
  /** `GET /eye-records` */
  listMine: () => Promise<EyeRecord[]>;
}

export interface PrescriptionsApi {
  /**
   * `POST /prescriptions/upload` — multipart. Pass the file as a `Blob`/`File`;
   * optional measurement fields are appended as form fields. The same
   * `requestId` on every try stores it once and answers with the same row.
   */
  upload: (
    file: Blob,
    fields?: UploadPrescriptionFields,
    requestId?: string,
  ) => Promise<Prescription>;
  /** `GET /prescriptions` */
  listMine: () => Promise<Prescription[]>;
  /** `GET /prescriptions/:id/download` */
  download: (id: string) => Promise<SignedDownloadUrl>;
}

/** Saved addresses (`/addresses/...`). */
export interface AddressesApi {
  /** `GET /addresses` — default first, then newest first */
  listMine: () => Promise<Address[]>;
  /** `POST /addresses` */
  create: (input: CreateAddressInput) => Promise<Address>;
  /** `PATCH /addresses/:id` */
  update: (id: string, input: UpdateAddressInput) => Promise<Address>;
  /** `DELETE /addresses/:id` */
  remove: (id: string) => Promise<{ id: string }>;
  /** `POST /addresses/:id/default` */
  setDefault: (id: string) => Promise<Address>;
}

/** Saved products (`/wishlist/...`). */
export interface WishlistApi {
  /** `GET /wishlist` — most recently saved first */
  list: () => Promise<WishlistItem[]>;
  /** `POST /wishlist/:productId` — idempotent */
  add: (productId: string) => Promise<{ productId: string }>;
  /** `DELETE /wishlist/:productId` — idempotent */
  remove: (productId: string) => Promise<{ productId: string }>;
}

/** The signed-in customer's notification feed (`/notifications/...`). */
export interface NotificationsApi {
  /** `GET /notifications` — newest first */
  list: (query?: NotificationQuery) => Promise<PaginatedNotifications>;
  /** `GET /notifications/unread-count` */
  unreadCount: () => Promise<{ count: number }>;
  /** `PATCH /notifications/:id/read` — idempotent */
  markRead: (id: string) => Promise<NotificationItem>;
  /** `POST /notifications/read-all` */
  markAllRead: () => Promise<{ count: number }>;
}

/** Product reviews (`/products/:productId/reviews`). `list` is public. */
export interface ReviewsApi {
  /** `GET /products/:productId/reviews` (public) */
  listForProduct: (productId: string) => Promise<ProductReviews>;
  /** `POST /products/:productId/reviews` */
  create: (productId: string, input: CreateReviewInput) => Promise<Review>;
}

/** Customer promo validation (`/promo/validate`). */
export interface PromotionsApi {
  /** `GET /banners` — returns active banners for the storefront carousel (public). */
  listActiveBanners: () => Promise<PromoBanner[]>;
  /** `POST /promo/validate` */
  validate: (input: ValidatePromoInput) => Promise<PromoValidationResult>;
}

/** Public branch directory (`/branches`). */
export interface BranchesApi {
  /** `GET /branches?q=` (public) */
  list: (q?: string) => Promise<Branch[]>;
  /** `GET /branches/:id` (public) */
  get: (id: string) => Promise<Branch>;
}

/** Authenticated self-service profile (`/me`). */
export interface AccountApi {
  /** `GET /me` */
  me: () => Promise<MeProfile>;
  /** `PATCH /me` */
  updateMe: (input: UpdateMeInput) => Promise<MeProfile>;
  /**
   * `POST /me/delete` (body `{ confirm: true }`) — C1. Anonymises the account
   * and deletes the sign-in. 409 `code: 'OPEN_ORDERS'` while an order is open.
   */
  deleteMe: () => Promise<void>;
}

/** Public contact form (`/contact`). */
export interface ContactApi {
  /** `POST /contact` (public) */
  submit: (input: ContactInput) => Promise<ContactResult>;
}

/** Super-admin surface — every route is gated by `@Roles('super_admin')`. */
export interface AdminApi {
  /** Wave 3: per-branch appointment slot settings (`appointments.read` / `.settings`). */
  appointmentSettings: {
    list: () => Promise<AppointmentSettings[]>;
    get: (branchId: string) => Promise<AppointmentSettings>;
    /** 400 `{ code: 'INVALID_SLOT_SETTINGS', message: string[] }` (every problem) on bad input. */
    update: (
      branchId: string,
      input: UpdateAppointmentSettingsInput,
    ) => Promise<AppointmentSettings>;
  };
  /** Wave 3: low-stock alerts (`inventory.read` / `inventory.reorder`). */
  lowStock: {
    list: (query?: LowStockQuery) => Promise<PaginatedList<LowStockItem>>;
    count: () => Promise<{ count: number }>;
    getSettings: () => Promise<LowStockSettings>;
    /** Unscoped callers only (403 `BRANCH_SCOPED_SETTING` otherwise). */
    updateSettings: (input: Partial<LowStockSettings>) => Promise<LowStockSettings>;
    setReorderPoint: (input: SetReorderPointInput) => Promise<LowStockItem[]>;
  };
  /** `GET /admin/analytics/cancellation-reasons` — SPEC-06 R8, `analytics.read`. */
  cancellationReasons: (query?: CancellationReasonsQuery) => Promise<CancellationReasonsReport>;
  /** Lens options editor — `settings.write`. */
  lensOptions: AdminLensOptionsApi;
  /** Delivery settings editor — `settings.write`. */
  delivery: AdminDeliveryApi;
  // SPEC-12 F
  /** Delivery zones and pickup stations — `settings.write`. */
  deliveryZones: AdminDeliveryZonesApi;
  /** Wave 4: public holidays / closures (`appointments.read` / `.settings`). */
  closures: AdminClosuresApi;
  /** Wave 4: editable policy text (`content.write`). */
  contentBlocks: AdminContentBlocksApi;
  // SPEC-12 E
  /** Editable SMS/email/push text (`notifications.templates`). */
  notificationTemplates: AdminNotificationTemplatesApi;
  /** Push broadcast (`notifications.broadcast`). */
  pushBroadcasts: AdminPushBroadcastsApi;
  // SPEC-12 D
  /** Storefront testimonials (`content.write`). */
  testimonials: AdminTestimonialsApi;
  /** Newsletter subscribers + CSV (`newsletter.read`). */
  newsletter: AdminNewsletterApi;
  /** WhatsApp support number (`content.write`). */
  supportContact: AdminSupportContactApi;
  // end SPEC-12 D
  orders: {
    /** `GET /admin/orders` */
    list: (query?: AdminListOrdersQuery) => Promise<PaginatedOrders<AdminOrderSummary>>;
    /** `GET /admin/orders/:id` */
    get: (id: string) => Promise<AdminOrderDetail>;
    /** `GET /admin/orders/export` — CSV (max 10k rows), same filters as `list`. */
    exportCsv: (query?: AdminOrdersExportQuery) => Promise<string>;
    /**
     * `POST /admin/orders/:id/cod-collected` — C8: cash received for a
     * cash-on-delivery order (payment_status → paid). Permission `orders.write`.
     */
    markCodCollected: (id: string, input?: MarkCodCollectedInput) => Promise<OrderDetail>;
    /** `PATCH /admin/orders/:id/status` */
    updateStatus: (id: string, input: AdminOrderStatusInput) => Promise<OrderDetail>;
    /**
     * `PATCH /admin/orders/:id/cancel` — SPEC-06 R3, the phone-call path.
     * Cancels an order with no customer request behind it. Refused when a
     * request is already pending for the order (decide that one instead),
     * and refused on a paid order until `acknowledgePaid` is set.
     */
    cancel: (id: string, input?: AdminOrderCancelInput) => Promise<{ id: string; status: string }>;
  };
  /** Customer cancellation requests — SPEC-06 R3. */
  cancellations: {
    /** `GET /admin/cancellations` */
    list: (status?: string) => Promise<AdminCancellationRequest[]>;
    /** `GET /admin/cancellations/pending-count` */
    pendingCount: () => Promise<{ count: number }>;
    /** `PATCH /admin/cancellations/:id/approve` — cancels the order. */
    approve: (
      id: string,
      acknowledgePaid?: boolean,
    ) => Promise<{ id: string; status: string; orderStatus: string }>;
    /** `PATCH /admin/cancellations/:id/decline` — the order keeps its status. */
    decline: (id: string, reason?: string) => Promise<{ id: string; status: string }>;
  };
  payments: {
    /** `GET /admin/payments/attention` — paid-and-cancelled orders, and reversals. */
    needingAttention: () => Promise<PaymentsNeedingAttention>;
    /** `POST /admin/payments/attention/resolve` — C6, permission `payments.reconcile`. */
    resolveAttention: (
      input: ResolvePaymentAttentionInput,
    ) => Promise<ResolvePaymentAttentionResult>;
    /** `GET /admin/payments/export` — CSV (max 10k rows), same filters as `list`. */
    exportCsv: (query?: AdminPaymentsExportQuery) => Promise<string>;
    /** `GET /admin/payments` */
    list: (query?: AdminListPaymentsQuery) => Promise<PaginatedPayments<AdminPayment>>;
    /** `POST /admin/payments/:id/reconcile` */
    reconcile: (id: string, input: ReconcilePaymentInput) => Promise<ReconcileResult>;
    /** `POST /admin/payments/:id/link` */
    link: (id: string, input: LinkPaymentInput) => Promise<ReconcileResult>;
  };
  products: {
    /** `GET /products/admin/all` — includes inactive products (gap G-2); `search` matches name, SKU or brand */
    listAll: (query?: AdminProductQuery) => Promise<Paginated<Product>>;
    /** `POST /products` */
    create: (input: CreateProductInput) => Promise<Product>;
    /** `PATCH /products/:id` */
    update: (id: string, input: UpdateProductInput) => Promise<Product>;
    /** `DELETE /products/:id` (soft-delete) */
    remove: (id: string) => Promise<ProductDeactivationResult>;
    /** `POST /products/:id/images` — multipart */
    uploadImage: (id: string, file: Blob) => Promise<ProductImageUploadResult>;
  };
  promos: {
    /** `GET /admin/promo-codes` */
    list: (query?: AdminPromoCodesQuery) => Promise<PaginatedList<PromoCode>>;
    /** `POST /admin/promo-codes` */
    create: (input: CreatePromoCodeInput) => Promise<PromoCode>;
    /** `PATCH /admin/promo-codes/:id` */
    update: (id: string, input: UpdatePromoCodeInput) => Promise<PromoCode>;
    /** `DELETE /admin/promo-codes/:id` */
    remove: (id: string) => Promise<DeletionResult>;
  };
  banners: {
    /** `GET /admin/promo-banners` */
    list: () => Promise<PromoBanner[]>;
    /** `POST /admin/promo-banners` */
    create: (input: CreatePromoBannerInput) => Promise<PromoBanner>;
    /** `PATCH /admin/promo-banners/:id` */
    update: (id: string, input: UpdatePromoBannerInput) => Promise<PromoBanner>;
    /** `DELETE /admin/promo-banners/:id` */
    remove: (id: string) => Promise<DeletionResult>;
    /** `POST /admin/promo-banners/upload` */
    uploadImage: (file: Blob) => Promise<{ url: string }>;
  };
  branches: {
    /** `GET /branches/admin/all` — includes inactive branches (gap G-3) */
    listAll: (q?: string) => Promise<Branch[]>;
    /** `POST /branches` */
    create: (input: CreateBranchInput) => Promise<Branch>;
    /** `PATCH /branches/:id` */
    update: (id: string, input: UpdateBranchInput) => Promise<Branch>;
    /** `DELETE /branches/:id` (204 No Content) */
    remove: (id: string) => Promise<void>;
  };
  reviews: {
    /** `GET /admin/reviews` — paginated (wave 3). */
    list: (query?: AdminReviewsQuery) => Promise<PaginatedList<AdminReview>>;
    /** `PATCH /admin/reviews/:id` */
    moderate: (id: string, input: UpdateReviewInput) => Promise<Review>;
  };
  appointments: {
    /** `GET /admin/appointments` — includes resolved customer/branch names */
    list: (query?: AdminAppointmentQuery) => Promise<PaginatedList<AdminAppointment>>;
    /** `PATCH /admin/appointments/:id` */
    update: (id: string, input: UpdateAppointmentInput) => Promise<Appointment>;
  };
  eyeRecords: {
    /** `GET /admin/eye-records?customerId=&status=` */
    list: (query?: EyeRecordQuery) => Promise<AdminEyeRecord[]>;
    /** `GET /admin/eye-records/:id` */
    get: (id: string) => Promise<AdminEyeRecord>;
    /** `PATCH /admin/eye-records/:id` */
    updateStatus: (id: string, input: UpdateEyeRecordStatusInput) => Promise<AdminEyeRecord>;
  };
  prescriptions: {
    /** `GET /admin/prescriptions` — paginated, with per-status totals (wave 3). */
    list: (query?: PrescriptionQuery) => Promise<AdminPrescriptionPage>;
    /** `GET /admin/prescriptions/:id/download` */
    download: (id: string) => Promise<SignedDownloadUrl>;
    /** `PATCH /admin/prescriptions/:id` */
    updateStatus: (id: string, input: UpdatePrescriptionStatusInput) => Promise<Prescription>;
  };
  customers: {
    /** `GET /admin/customers` — paginated, searchable, sortable (wave 3). */
    list: (query?: AdminCustomersQuery) => Promise<PaginatedList<AdminCustomer>>;
    /** `GET /admin/customers/:id/overview` — Customer 360, permission-filtered. */
    overview: (id: string) => Promise<Customer360>;
    /** `POST /admin/customers/:id/notes` — permission `customers.notes`. */
    addNote: (id: string, body: string) => Promise<CustomerNote>;
    /** `PATCH /admin/customers/:id` */
    setStatus: (id: string, input: SetCustomerStatusInput) => Promise<AdminCustomer>;
  };
  /** Staff directory — CR-01 R1. Every route requires `staff.manage` (Super Admin only). */
  staff: {
    /** `GET /admin/staff` */
    list: () => Promise<AdminStaff[]>;
    /** `GET /admin/staff/roles` — the 7 roles, for the role picker */
    listRoles: () => Promise<Role[]>;
    /** `POST /admin/staff` */
    create: (input: CreateStaffInput) => Promise<AdminStaff>;
    /** `PATCH /admin/staff/:id` */
    update: (id: string, input: UpdateStaffInput) => Promise<AdminStaff>;
    /** `PATCH /admin/staff/:id/status` */
    setStatus: (id: string, input: SetStaffStatusInput) => Promise<AdminStaff>;
  };
  /** Read-only audit trail — CR-01 R1. `audit_log.read`, Super Admin only. */
  auditLog: {
    /** `GET /admin/audit-log` — optional filters + pagination */
    list: (query?: AdminAuditLogQuery) => Promise<PaginatedAuditLog>;
  };
  inventory: {
    /** `GET /admin/inventory?page=&limit=&search=&categoryId=&lowStockOnly=&includeInactive=` — one page, by product */
    list: (query?: AdminInventoryQuery) => Promise<InventoryResponse>;
    /** `GET /admin/inventory/reconciliation` */
    reconciliation: () => Promise<InventoryReconciliationResponse>;
    /** `GET /admin/inventory/serials?branchId=&productId=&search=&limit=` */
    serials: (query?: {
      branchId?: string;
      productId?: string;
      /** Serial number contains this (server-side, case-insensitive). */
      search?: string;
      limit?: number;
    }) => Promise<InventorySerial[]>;
    /** `GET /admin/inventory/serials/:id/history` */
    serialHistory: (id: string) => Promise<SerialHistory>;
    /** `GET /admin/inventory/aging?minimumDays=` */
    aging: (minimumDays?: number) => Promise<AgingSerial[]>;
  };
  suppliers: {
    list: (activeOnly?: boolean) => Promise<Supplier[]>;
    get: (id: string) => Promise<Supplier>;
    create: (input: CreateSupplierInput) => Promise<Supplier>;
    update: (id: string, input: UpdateSupplierInput) => Promise<Supplier>;
  };
  grn: {
    list: (query?: {
      status?: 'draft' | 'posted';
      supplierId?: string;
      branchId?: string;
    }) => Promise<Grn[]>;
    get: (id: string) => Promise<Grn>;
    create: (input: CreateGrnInput) => Promise<Grn>;
    replaceItems: (id: string, items: CreateGrnInput['items']) => Promise<Grn>;
    post: (
      id: string,
      input: { serials: { grn_item_id: string; serial_number: string }[] },
    ) => Promise<Grn>;
  };
  transfers: {
    list: (query?: {
      status?: Transfer['status'];
      fromBranchId?: string;
      toBranchId?: string;
    }) => Promise<Transfer[]>;
    get: (id: string) => Promise<Transfer>;
    dispatch: (input: DispatchTransferInput) => Promise<Transfer>;
    receive: (id: string, input: ReceiveTransferInput) => Promise<Transfer>;
  };
  adjustments: {
    listReasons: () => Promise<AdjustmentReason[]>;
    list: (branchId?: string) => Promise<Adjustment[]>;
    get: (id: string) => Promise<Adjustment>;
    create: (input: CreateAdjustmentInput) => Promise<Adjustment>;
  };
  stockCounts: {
    list: (query?: { branchId?: string; status?: StockCount['status'] }) => Promise<StockCount[]>;
    get: (id: string) => Promise<StockCount>;
    start: (branchId: string) => Promise<StockCount>;
    scan: (id: string, input: ScanStockCountInput) => Promise<StockCount>;
    accept: (id: string) => Promise<StockCount>;
  };
  /** `GET /admin/dashboard` */
  dashboard: (query?: DashboardQuery) => Promise<DashboardResponse>;
  /** `GET /admin/analytics` */
  analytics: (query?: AnalyticsQuery) => Promise<AnalyticsResponse>;
  /** CR-01 R3/R4 reports — permission `reports.read`. */
  reports: {
    /** `GET /admin/reports/products` */
    products: (query?: ProductReportQuery) => Promise<ProductReportResponse>;
    /** `GET /admin/reports/products/export` → CSV text (all rows). */
    productsCsv: (query?: ProductReportQuery) => Promise<string>;
    /** `GET /admin/reports/branches` */
    branches: (query?: BranchReportQuery) => Promise<BranchReportResponse>;
    /** `GET /admin/reports/branches/export` → CSV text. */
    branchesCsv: (query?: BranchReportQuery) => Promise<string>;
  };
}
