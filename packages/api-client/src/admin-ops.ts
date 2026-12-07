/**
 * Wave 3 admin-ops types: server-side pagination for admin lists, appointment
 * slot settings, low-stock alerts, Customer 360 and cancellation-reason
 * analytics (SPEC-06 R8). Kept in their own file so the shared `types.ts`
 * stays small to merge.
 */
import type { AdminCustomer, AppointmentStatus, Prescription, PrescriptionStatus } from './types';

// ─── Pagination ─────────────────────────────────────────────────────────────

/** The admin list envelope — same shape as `PaginatedOrders`. */
export interface PaginatedList<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Common admin list params. `pageSize` max 100; `search` max 100 chars. */
export interface AdminListQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  sortDir?: 'asc' | 'desc';
}

export interface AdminCustomersQuery extends AdminListQuery {
  sort?: 'created_at' | 'full_name' | 'email';
  status?: 'active' | 'deactivated';
}

export interface AdminAppointmentsListQuery extends AdminListQuery {
  branchId?: string;
  status?: AppointmentStatus;
  /** One calendar date, YYYY-MM-DD (Africa/Nairobi). */
  date?: string;
  /** Inclusive range, YYYY-MM-DD. */
  from?: string;
  to?: string;
  sort?: 'scheduled_at' | 'created_at' | 'status';
}

export interface AdminReviewsQuery extends AdminListQuery {
  status?: 'pending' | 'approved' | 'flagged';
  rating?: number;
  sort?: 'created_at' | 'rating';
}

export interface AdminPrescriptionsQuery extends AdminListQuery {
  customerId?: string;
  status?: PrescriptionStatus;
  sort?: 'created_at' | 'processed_at';
}

export interface AdminPromoCodesQuery extends AdminListQuery {
  sort?: 'created_at' | 'code' | 'uses' | 'expires_at';
  status?: 'active' | 'inactive' | 'expired';
}

export interface AdminPrescriptionRow extends Prescription {
  customer: {
    id: string;
    full_name: string | null;
    email: string | null;
    phone: string | null;
  } | null;
}

/** `GET /admin/prescriptions` — a page plus per-status totals for the tiles. */
export interface AdminPrescriptionPage extends PaginatedList<AdminPrescriptionRow> {
  summary: { pending: number; processed: number };
}

export type PaginatedCustomers = PaginatedList<AdminCustomer>;

// ─── Appointment slot settings ──────────────────────────────────────────────

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type TimeWindow = [string, string];

/** Allowed slot lengths (minutes) — mirrors migration 0072's CHECK. */
export const SLOT_MINUTE_OPTIONS = [10, 15, 20, 30, 45, 60, 90, 120] as const;

export interface AppointmentSettings {
  branchId: string;
  branchName: string;
  isActive: boolean;
  slotMinutes: number;
  /** Max bookings per slot. */
  capacity: number;
  hours: Record<Weekday, TimeWindow | null>;
  breaks: Record<Weekday, TimeWindow[]>;
}

/** Body for `PUT /admin/appointment-settings/:branchId`. 400 `INVALID_SLOT_SETTINGS` lists every problem in `message`. */
export interface UpdateAppointmentSettingsInput {
  slotMinutes: number;
  capacity: number;
  hours: Partial<Record<Weekday, TimeWindow | null>>;
  breaks?: Partial<Record<Weekday, TimeWindow[] | null>>;
}

// ─── Low stock ──────────────────────────────────────────────────────────────

export interface LowStockQuery extends AdminListQuery {
  branchId?: string;
  /** true = every stock row (for editing reorder points), not only low ones. */
  includeAll?: boolean;
  sort?: 'shortfall' | 'stock' | 'product_name' | 'branch_name';
}

export interface LowStockItem {
  productId: string;
  productName: string;
  sku: string;
  branchId: string;
  branchName: string;
  stock: number;
  reorderPoint: number;
  reorderPointSource: 'branch' | 'product' | 'default';
  shortfall: number;
  isLow: boolean;
}

/** Body for `PUT /admin/inventory/reorder-point`. `null` clears; no `branchId` = product default. */
export interface SetReorderPointInput {
  productId: string;
  branchId?: string | null;
  reorderPoint: number | null;
}

export interface LowStockSettings {
  defaultReorderPoint: number;
  dailyAlert: boolean;
}

// ─── Customer 360 ───────────────────────────────────────────────────────────

export type Customer360Section =
  | 'orders'
  | 'payments'
  | 'appointments'
  | 'prescriptions'
  | 'eyeRecords'
  | 'reviews';

export interface Customer360Order {
  id: string;
  order_number: string;
  status: string;
  payment_status: string;
  payment_method: string | null;
  total_kes: number;
  created_at: string;
  branch_id: string | null;
  cancel_reason_code: string | null;
}

export interface Customer360Payment {
  id: string;
  provider: 'mpesa' | 'pesapal';
  order_id: string | null;
  order_number: string | null;
  reference: string | null;
  amount_kes: number | null;
  status: string;
  received_at: string;
}

export interface Customer360Appointment {
  id: string;
  type: string;
  scheduled_at: string;
  status: AppointmentStatus;
  notes: string | null;
  branch_id: string;
  branch_name: string | null;
}

export interface Customer360Prescription {
  id: string;
  order_id: string | null;
  status: PrescriptionStatus;
  sphere_od: number | null;
  sphere_os: number | null;
  cyl_od: number | null;
  cyl_os: number | null;
  axis_od: number | null;
  axis_os: number | null;
  pd: number | null;
  processed_at: string | null;
  created_at: string;
}

export interface Customer360EyeRecord {
  id: string;
  full_name: string;
  status: string;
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
  created_at: string;
  branch_id: string | null;
}

export interface Customer360Review {
  id: string;
  rating: number;
  body: string | null;
  status: string;
  created_at: string;
  product_name: string | null;
}

export interface Customer360WishlistItem {
  product_id: string;
  created_at: string;
  product_name: string | null;
  sku: string | null;
  price_kes: number | null;
  is_active: boolean | null;
}

export interface CustomerNote {
  id: string;
  body: string;
  author_name: string | null;
  created_at: string;
}

export interface Customer360Address {
  id: string;
  label: string | null;
  name: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  county: string | null;
  is_default: boolean;
}

/** `GET /admin/customers/:id/overview`. A null section = hidden by permission (see `hiddenSections`). */
export interface Customer360 {
  profile: {
    id: string;
    fullName: string | null;
    email: string | null;
    phone: string | null;
    createdAt: string;
    deactivatedAt: string | null;
    deletedAt: string | null;
  };
  addresses: Customer360Address[];
  stats: {
    orderCount: number | null;
    /** Null without `payments.read`. */
    lifetimeSpendKes: number | null;
    lastOrderAt: string | null;
    appointmentCount: number | null;
    wishlistCount: number;
  };
  orders: Customer360Order[] | null;
  payments: Customer360Payment[] | null;
  appointments: Customer360Appointment[] | null;
  prescriptions: Customer360Prescription[] | null;
  eyeRecords: Customer360EyeRecord[] | null;
  reviews: Customer360Review[] | null;
  wishlist: Customer360WishlistItem[];
  notes: CustomerNote[];
  hiddenSections: Customer360Section[];
  canAddNote: boolean;
  branchScope: string | null;
}

// ─── Cancellation reasons (SPEC-06 R8) ──────────────────────────────────────

export type CancellationReasonCode =
  | 'changed_mind'
  | 'ordered_by_mistake'
  | 'wrong_size_or_style'
  | 'found_better_price'
  | 'delivery_too_slow'
  | 'payment_issue'
  | 'prescription_issue'
  | 'duplicate_order'
  | 'out_of_stock'
  | 'customer_unreachable'
  | 'suspected_fraud'
  | 'payment_expired'
  | 'other';

export interface CancellationReason {
  code: CancellationReasonCode;
  label: string;
  /** customer = offered to customers; staff = admin only; system = automatic. */
  audience: 'customer' | 'staff' | 'system';
}

/** Mirror of the API's list (also served at `GET /cancellation-reasons`). */
export const CANCELLATION_REASONS: readonly CancellationReason[] = [
  { code: 'changed_mind', label: 'Changed my mind', audience: 'customer' },
  { code: 'ordered_by_mistake', label: 'Ordered by mistake', audience: 'customer' },
  { code: 'wrong_size_or_style', label: 'Wrong size, style or colour', audience: 'customer' },
  { code: 'found_better_price', label: 'Found a better price elsewhere', audience: 'customer' },
  { code: 'delivery_too_slow', label: 'Delivery takes too long', audience: 'customer' },
  { code: 'payment_issue', label: 'Problem with payment', audience: 'customer' },
  { code: 'prescription_issue', label: 'Prescription or lens problem', audience: 'customer' },
  { code: 'duplicate_order', label: 'Duplicate order', audience: 'customer' },
  { code: 'out_of_stock', label: 'Item out of stock', audience: 'staff' },
  { code: 'customer_unreachable', label: 'Customer unreachable', audience: 'staff' },
  { code: 'suspected_fraud', label: 'Suspected fraud', audience: 'staff' },
  { code: 'payment_expired', label: 'Not paid in time (automatic)', audience: 'system' },
  { code: 'other', label: 'Other', audience: 'customer' },
];

export interface CancellationReasonsQuery {
  from?: string;
  to?: string;
  bucket?: 'day' | 'week' | 'month';
}

export interface CancellationReasonBreakdown {
  /** A reason code, or `unspecified` when none was given. */
  code: string;
  label: string;
  cancelled: number;
  requested: number;
  declined: number;
  /** Share of cancelled orders in the window, 0..1. */
  share: number;
}

/** `GET /admin/analytics/cancellation-reasons`. */
export interface CancellationReasonsReport {
  from: string;
  to: string;
  bucket: 'day' | 'week' | 'month';
  totalCancelled: number;
  totalRequests: number;
  reasons: CancellationReasonBreakdown[];
  bySource: { customer_request: number; admin: number; system: number; unknown: number };
  periods: { period: string; total: number; byReason: Record<string, number> }[];
  recentNotes: {
    orderId: string;
    orderNumber: string;
    code: string | null;
    label: string;
    note: string;
    cancelledAt: string;
  }[];
  truncated: boolean;
}
