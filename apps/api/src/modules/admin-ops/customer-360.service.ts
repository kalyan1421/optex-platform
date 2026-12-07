import { Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { PermissionsService } from '../permissions/permissions.service';

/** Rows per section; the page links out to the full lists for more. */
const SECTION_LIMIT = 50;

/**
 * Which permission unlocks which section of the Customer 360 page. A section
 * the caller cannot see is omitted from the response (null) and named in
 * `hiddenSections`, so the UI can say so instead of showing an empty list
 * that reads as "this customer has none".
 */
export const SECTION_PERMISSIONS = {
  orders: 'orders.read',
  payments: 'payments.read',
  appointments: 'appointments.read',
  prescriptions: 'prescriptions.read',
  eyeRecords: 'eye_records.read',
  reviews: 'reviews.moderate',
} as const;
export type GatedSection = keyof typeof SECTION_PERMISSIONS;

/** Sections the caller may not see, given their permission set. */
export function hiddenSectionsFor(granted: Set<string>): GatedSection[] {
  return (Object.keys(SECTION_PERMISSIONS) as GatedSection[]).filter(
    (s) => !granted.has(SECTION_PERMISSIONS[s]),
  );
}

type Row = Record<string, unknown>;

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
  addresses: Row[];
  stats: {
    orderCount: number | null;
    /** Paid orders' total, KES. Null when the caller lacks `payments.read`. */
    lifetimeSpendKes: number | null;
    lastOrderAt: string | null;
    appointmentCount: number | null;
    wishlistCount: number;
  };
  orders: Row[] | null;
  payments: Row[] | null;
  appointments: Row[] | null;
  prescriptions: Row[] | null;
  eyeRecords: Row[] | null;
  reviews: Row[] | null;
  wishlist: Row[];
  notes: Row[];
  hiddenSections: GatedSection[];
  canAddNote: boolean;
  /** Set for branch-scoped callers: orders/appointments are limited to it. */
  branchScope: string | null;
}

/**
 * Admin Customer 360 (wave 3, admin-ops): everything about one customer in
 * one call, filtered by the caller's permissions (finance — payments and
 * lifetime spend — only with `payments.read`).
 *
 * Branch scoping matches the customer list (audit A-01): a branch-scoped
 * caller only reaches a customer with an appointment or order at their
 * branch (404 otherwise), and sees only that branch's orders, appointments
 * and eye records.
 */
@Injectable()
export class Customer360Service {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly permissions: PermissionsService,
    private readonly auditLog: AuditLogService,
  ) {}

  private get db() {
    return this.supabase.client;
  }

  async get(customerId: string, user: AuthUser): Promise<Customer360> {
    const granted = user.role
      ? await this.permissions.getPermissions(user.role)
      : new Set<string>();
    const can = (s: GatedSection) => granted.has(SECTION_PERMISSIONS[s]);
    const branch = user.branchId ?? null;

    const { data: customer, error } = await this.db
      .from('customers')
      .select('id, full_name, email, phone, created_at, deactivated_at, deleted_at')
      .eq('id', customerId)
      .maybeSingle<{
        id: string;
        full_name: string | null;
        email: string | null;
        phone: string | null;
        created_at: string;
        deactivated_at: string | null;
        deleted_at: string | null;
      }>();
    if (error) throw toHttpException(error);
    if (!customer) throw new NotFoundException('Customer not found');
    if (branch && !(await this.seenAtBranch(customerId, branch))) {
      throw new NotFoundException('Customer not found');
    }

    const ordersQ = () => {
      let q = this.db
        .from('orders')
        .select(
          'id, order_number, status, payment_status, payment_method, total_kes, created_at, branch_id, cancel_reason_code',
          { count: 'exact' },
        )
        .eq('customer_id', customerId)
        .order('created_at', { ascending: false })
        .limit(SECTION_LIMIT);
      if (branch) q = q.eq('branch_id', branch);
      return q;
    };
    const apptQ = () => {
      let q = this.db
        .from('appointments')
        .select('id, type, scheduled_at, status, notes, branch_id, branch:branches(name)', {
          count: 'exact',
        })
        .eq('customer_id', customerId)
        .order('scheduled_at', { ascending: false })
        .limit(SECTION_LIMIT);
      if (branch) q = q.eq('branch_id', branch);
      return q;
    };
    const eyeQ = () => {
      let q = this.db
        .from('eye_records')
        .select(
          'id, full_name, status, sphere_od, sphere_os, cyl_od, cyl_os, axis_od, axis_os, add_od, add_os, pd_od, pd_os, created_at, branch_id',
        )
        .eq('customer_id', customerId)
        .order('created_at', { ascending: false })
        .limit(SECTION_LIMIT);
      if (branch) q = q.eq('branch_id', branch);
      return q;
    };
    const none = Promise.resolve({ data: null, error: null, count: null });

    const [orders, appointments, prescriptions, eyeRecords, reviews, wishlist, notes, addresses] =
      await Promise.all([
        can('orders') || can('payments') ? ordersQ() : none,
        can('appointments') ? apptQ() : none,
        can('prescriptions')
          ? this.db
              .from('prescriptions')
              .select(
                'id, order_id, status, sphere_od, sphere_os, cyl_od, cyl_os, axis_od, axis_os, pd, processed_at, created_at',
              )
              .eq('customer_id', customerId)
              .order('created_at', { ascending: false })
              .limit(SECTION_LIMIT)
          : none,
        can('eyeRecords') ? eyeQ() : none,
        can('reviews')
          ? this.db
              .from('product_reviews')
              .select('id, rating, body, status, created_at, product:products(name)')
              .eq('customer_id', customerId)
              .order('created_at', { ascending: false })
              .limit(SECTION_LIMIT)
          : none,
        this.db
          .from('wishlist_items')
          .select('product_id, created_at, product:products(name, sku, price_kes, is_active)')
          .eq('customer_id', customerId)
          .order('created_at', { ascending: false })
          .limit(SECTION_LIMIT),
        this.db
          .from('customer_notes')
          .select('id, body, author_name, created_at')
          .eq('customer_id', customerId)
          .order('created_at', { ascending: false })
          .limit(SECTION_LIMIT),
        this.db
          .from('customer_addresses')
          .select('id, label, name, phone, address, city, county, is_default')
          .eq('customer_id', customerId)
          .order('is_default', { ascending: false }),
      ]);
    for (const r of [
      orders,
      appointments,
      prescriptions,
      eyeRecords,
      reviews,
      wishlist,
      notes,
      addresses,
    ]) {
      if (r.error) throw toHttpException(r.error);
    }

    const orderRows = (orders.data ?? []) as Row[];
    let payments: Row[] | null = null;
    let lifetimeSpendKes: number | null = null;
    if (can('payments')) {
      payments = await this.payments(orderRows);
      lifetimeSpendKes = await this.lifetimeSpend(customerId, branch);
    }

    const unwrapName = (v: unknown): string | null => {
      const o = Array.isArray(v) ? v[0] : v;
      return (o as { name?: string } | null)?.name ?? null;
    };

    // Accessing a customer's whole record (health data included) is itself
    // worth recording, as prescriptions downloads already are.
    await this.auditLog.record({
      actor: user,
      action: 'customers.view_360',
      resourceType: 'customers',
      resourceId: customerId,
    });

    return {
      profile: {
        id: customer.id,
        fullName: customer.full_name,
        email: customer.email,
        phone: customer.phone,
        createdAt: customer.created_at,
        deactivatedAt: customer.deactivated_at,
        deletedAt: customer.deleted_at,
      },
      addresses: (addresses.data ?? []) as Row[],
      stats: {
        orderCount: can('orders') || can('payments') ? (orders.count ?? orderRows.length) : null,
        lifetimeSpendKes,
        lastOrderAt: (orderRows[0]?.created_at as string | undefined) ?? null,
        appointmentCount: can('appointments')
          ? (appointments.count ?? (appointments.data ?? []).length)
          : null,
        wishlistCount: (wishlist.data ?? []).length,
      },
      orders: can('orders') ? orderRows : null,
      payments,
      appointments: can('appointments')
        ? ((appointments.data ?? []) as Row[]).map(({ branch: b, ...rest }) => ({
            ...rest,
            branch_name: unwrapName(b),
          }))
        : null,
      prescriptions: can('prescriptions') ? ((prescriptions.data ?? []) as Row[]) : null,
      eyeRecords: can('eyeRecords') ? ((eyeRecords.data ?? []) as Row[]) : null,
      reviews: can('reviews')
        ? ((reviews.data ?? []) as Row[]).map(({ product, ...rest }) => ({
            ...rest,
            product_name: unwrapName(product),
          }))
        : null,
      wishlist: ((wishlist.data ?? []) as Row[]).map(({ product, ...rest }) => {
        const p = (Array.isArray(product) ? product[0] : product) as Row | null;
        return {
          ...rest,
          product_name: (p?.name as string) ?? null,
          sku: (p?.sku as string) ?? null,
          price_kes: (p?.price_kes as number) ?? null,
          is_active: (p?.is_active as boolean) ?? null,
        };
      }),
      notes: (notes.data ?? []) as Row[],
      hiddenSections: hiddenSectionsFor(granted),
      canAddNote: granted.has('customers.notes'),
      branchScope: branch,
    };
  }

  async addNote(customerId: string, body: string, user: AuthUser): Promise<Row> {
    const { data: customer, error: lookupError } = await this.db
      .from('customers')
      .select('id')
      .eq('id', customerId)
      .maybeSingle();
    if (lookupError) throw toHttpException(lookupError);
    if (!customer) throw new NotFoundException('Customer not found');
    if (user.branchId && !(await this.seenAtBranch(customerId, user.branchId))) {
      throw new NotFoundException('Customer not found');
    }

    const { data: staff } = await this.db
      .from('staff_users')
      .select('full_name')
      .eq('auth_user_id', user.id)
      .maybeSingle<{ full_name: string }>();

    const { data, error } = await this.db
      .from('customer_notes')
      .insert({
        customer_id: customerId,
        body: body.trim(),
        author_id: user.id,
        author_name: staff?.full_name ?? user.email ?? null,
      })
      .select('id, body, author_name, created_at')
      .single();
    if (error) throw toHttpException(error);

    await this.auditLog.record({
      actor: user,
      action: 'customers.note_add',
      resourceType: 'customer_notes',
      resourceId: (data as { id: string }).id,
      metadata: { customerId },
    });
    return data as Row;
  }

  private async seenAtBranch(customerId: string, branchId: string): Promise<boolean> {
    const [a, o] = await Promise.all([
      this.db
        .from('appointments')
        .select('id', { count: 'exact', head: true })
        .eq('customer_id', customerId)
        .eq('branch_id', branchId),
      this.db
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .eq('customer_id', customerId)
        .eq('branch_id', branchId),
    ]);
    if (a.error) throw toHttpException(a.error);
    if (o.error) throw toHttpException(o.error);
    return (a.count ?? 0) + (o.count ?? 0) > 0;
  }

  private async lifetimeSpend(customerId: string, branch: string | null): Promise<number> {
    let q = this.db
      .from('orders')
      .select('total_kes')
      .eq('customer_id', customerId)
      .eq('payment_status', 'paid')
      .limit(5000);
    if (branch) q = q.eq('branch_id', branch);
    const { data, error } = await q;
    if (error) throw toHttpException(error);
    return ((data ?? []) as { total_kes: number | string }[]).reduce(
      (sum, r) => sum + Number(r.total_kes || 0),
      0,
    );
  }

  /** M-Pesa and Pesapal attempts on the listed orders, newest first. */
  private async payments(orderRows: Row[]): Promise<Row[]> {
    const ids = orderRows.map((o) => o.id as string);
    if (ids.length === 0) return [];
    const numberOf = new Map(orderRows.map((o) => [o.id as string, o.order_number as string]));
    const [mpesa, pesapal] = await Promise.all([
      this.db
        .from('mpesa_transactions')
        .select('id, order_id, mpesa_ref, amount_kes, status, received_at')
        .in('order_id', ids)
        .order('received_at', { ascending: false })
        .limit(SECTION_LIMIT),
      this.db
        .from('pesapal_transactions')
        .select('id, order_id, pesapal_order_id, amount_kes, method, status, received_at')
        .in('order_id', ids)
        .order('received_at', { ascending: false })
        .limit(SECTION_LIMIT),
    ]);
    if (mpesa.error) throw toHttpException(mpesa.error);
    if (pesapal.error) throw toHttpException(pesapal.error);
    const rows: Row[] = [
      ...((mpesa.data ?? []) as Row[]).map((r) => ({
        id: r.id,
        provider: 'mpesa',
        order_id: r.order_id,
        order_number: numberOf.get(r.order_id as string) ?? null,
        reference: r.mpesa_ref,
        amount_kes: r.amount_kes,
        status: r.status,
        received_at: r.received_at,
      })),
      ...((pesapal.data ?? []) as Row[]).map((r) => ({
        id: r.id,
        provider: 'pesapal',
        order_id: r.order_id,
        order_number: numberOf.get(r.order_id as string) ?? null,
        reference: r.pesapal_order_id,
        amount_kes: r.amount_kes,
        status: r.status,
        received_at: r.received_at,
      })),
    ];
    return rows
      .sort((a, b) => String(b.received_at).localeCompare(String(a.received_at)))
      .slice(0, SECTION_LIMIT);
  }
}
