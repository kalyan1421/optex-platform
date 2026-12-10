import { positiveIntEnv } from '../../common/env-int';
import { sanitizeSearchTerm } from '../../common/search-term';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthUser } from '../../auth/auth-user';
import type { Env } from '../../config/env';
import { csvDocument } from '../../common/csv';
import { assertPromoCodesEnabled } from '../../common/promo-codes';
import {
  resolveFirstImage,
  summaryLines,
  type SummaryLineRow,
  type ThumbnailItemRow,
} from './order-thumbnail';
import { CartService } from '../cart/cart.service';
import { computeDeliveryFee, snapshotToView } from '../lenses/lens-pricing';
import { LensesService } from '../lenses/lenses.service';
import { DeliveryService } from '../delivery/delivery.service';
import type { ClientChannel } from '../../common/client-info';
import {
  isUnknownColumnError,
  isUnknownFunctionError,
  toHttpException,
} from '../../common/supabase-error';
import {
  firstReachedAt,
  sortHistory,
  toCustomerHistory,
  type StatusHistoryRow,
} from './status-history';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { CustomerNotificationsService } from '../customer-notifications/customer-notifications.service';
import { EmailService } from '../notifications/email.service';
import { SmsService } from '../notifications/sms.service';
import { escapeHtml } from '../notifications/templates/template-render';
import { NotificationTemplatesService } from '../notifications/templates/notification-templates.service';
import { CheckoutDeliveryOption, CheckoutDto, CheckoutPaymentMethod } from './dto/checkout.dto';
import { OrderStatus } from './dto/admin-list-orders-query.dto';
import { AdminOrderStatusDto } from './dto/admin-order-status.dto';
import { ListOrdersQueryDto } from './dto/list-orders-query.dto';
import { AdminListOrdersQueryDto } from './dto/admin-list-orders-query.dto';
import {
  AdminOrderDetailView,
  AdminOrderPrescriptionView,
  AdminOrderRefundView,
  AdminOrderStatusHistoryView,
  AdminOrderSummaryView,
  CheckoutResultView,
  OrderDeliveryView,
  OrderDetailView,
  OrderItemView,
  OrderPaymentTransactionView,
  OrderSummaryView,
  OrderTrackingView,
  PaginatedOrders,
  PaymentInstruction,
  TrackingStageView,
} from './dto/order-views';

/**
 * Money math (VAT 16% on the post-discount base, flat 300 KES delivery / free
 * pickup) now lives in the `place_order` Postgres RPC (migration 0008), which is
 * the single server-authoritative source for checkout amounts.
 *
 * Legal forward transitions for the admin status workflow. Keyed by current
 * status → set of allowed next statuses. `delivered` is terminal.
 *
 * `cancelled` is deliberately absent from every list: this endpoint has no R5
 * paid-order acknowledgement gate and no customer notification, so routing a
 * cancellation through it would silently bypass both. `CancellationService`
 * (`approve()` for a customer request, `adminCancel()` for the phone-call path
 * — SPEC-06 R3) is the only way an order becomes `cancelled`.
 */
const STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.PENDING_PAYMENT]: [OrderStatus.RECEIVED, OrderStatus.PROCESSING],
  [OrderStatus.RECEIVED]: [OrderStatus.PROCESSING],
  [OrderStatus.PROCESSING]: [OrderStatus.DISPATCHED],
  [OrderStatus.DISPATCHED]: [OrderStatus.DELIVERED],
  [OrderStatus.DELIVERED]: [],
  [OrderStatus.CANCELLED]: [],
};

/**
 * Statuses reached via `adminUpdateStatus` that tell the customer in-app and by
 * push, using the `order.status.<status>` template (SPEC-12 E).
 * `pending_payment` and `cancelled` are absent: the former is covered by
 * checkout's own "order placed" notification, and cancellation always
 * flows through `CancellationService` instead (see the comment above
 * `STATUS_TRANSITIONS`), which sends its own.
 */
const NOTIFIED_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set([
  OrderStatus.RECEIVED,
  OrderStatus.PROCESSING,
  OrderStatus.DISPATCHED,
  OrderStatus.DELIVERED,
]);

/** Ordered fulfilment stages for the tracking timeline (excludes cancelled). */
const TRACKING_STAGES: { key: TrackingStageView['key']; label: string }[] = [
  { key: 'received', label: 'Received' },
  { key: 'processing', label: 'Processing' },
  { key: 'dispatched', label: 'Dispatched' },
  { key: 'delivered', label: 'Delivered' },
];

/**
 * Branch-pickup orders use the same four statuses, but "dispatched" means the
 * order is on its way to the collecting branch and "delivered" means the
 * customer collected it. Only the wording changes; the keys stay the same.
 * Labels stay short: the app's progress bar fits about 12 characters.
 */
const PICKUP_STAGE_LABELS: Partial<Record<TrackingStageView['key'], string>> = {
  dispatched: 'On its way',
  delivered: 'Collected',
};

/** True when the order's shipping block records a branch pickup. */
function isBranchPickup(shipping: unknown): boolean {
  if (!shipping || typeof shipping !== 'object') return false;
  const s = shipping as Record<string, unknown>;
  return (
    s.deliveryOption === 'pickup' ||
    (typeof s.pickupBranchId === 'string' && s.pickupBranchId.length > 0) ||
    (typeof s.address === 'string' && s.address.startsWith('Collect at Optex'))
  );
}

/** Maps an `order_status` value to its position in the tracking timeline. */
const STATUS_TO_STAGE_INDEX: Record<string, number> = {
  // pending_payment sits "before" Received in the timeline (index -1 → nothing lit)
  pending_payment: -1,
  received: 0,
  processing: 1,
  dispatched: 2,
  delivered: 3,
};

/** C7: stable `code` for the open-pending-orders ceiling. */
export const TOO_MANY_PENDING_ORDERS = 'TOO_MANY_PENDING_ORDERS';

/**
 * C5: how many unpaid (`pending_payment`) orders one customer may hold at once.
 * Each one reserves stock until it expires, so without a ceiling one account
 * could take a product off sale by checking out repeatedly and never paying.
 * Three covers "changed my mind about the frame" twice. Read per call so the
 * e2e suite can raise it.
 */
export const maxPendingOrders = (): number => positiveIntEnv('MAX_PENDING_ORDERS', 3);

/**
 * The free-form part of a line's `lens_option`: the reserved `lens` key (ids
 * the API wrote, priced in `lens_selection`) is dropped so clients that render
 * the free-form keys do not print it.
 */
function withoutLensKey(lensOption: unknown): unknown | null {
  if (!lensOption || typeof lensOption !== 'object') return lensOption ?? null;
  const rest = { ...(lensOption as Record<string, unknown>) };
  delete rest.lens;
  return Object.keys(rest).length > 0 ? rest : null;
}

/** Review fix (b7debde #6): stable `code` for the open-COD-orders ceiling. */
export const TOO_MANY_OPEN_COD_ORDERS = 'TOO_MANY_OPEN_COD_ORDERS';

/** Stable `code` when a pickup names a branch that is unknown or not active. */
export const PICKUP_BRANCH_UNAVAILABLE = 'PICKUP_BRANCH_UNAVAILABLE';

/**
 * How many open cash-on-delivery orders (in fulfilment, cash not yet
 * collected) one customer may hold. A COD order reserves stock immediately and
 * never expires, so without a ceiling one account could take products off sale
 * at no cost. Read per call so the e2e suite can raise it.
 */
export const maxOpenCodOrders = (): number => positiveIntEnv('MAX_OPEN_COD_ORDERS', 3);

/** Statuses in which a COD order is still "open" for {@link maxOpenCodOrders}. */
export const OPEN_COD_STATUSES = ['received', 'processing', 'dispatched'] as const;

/** C6: admin CSV export ceiling. */
const ORDER_EXPORT_MAX_ROWS = 10_000;

/**
 * C5: when an unpaid order expires, as ISO-8601 — `null` for any order that is
 * not awaiting payment. Pure so the unit suite can pin it down.
 */
export function orderExpiresAt(
  order: { status: string; created_at: string },
  ttlMinutes: number,
): string | null {
  if (order.status !== OrderStatus.PENDING_PAYMENT) return null;
  const created = Date.parse(order.created_at);
  if (!Number.isFinite(created)) return null;
  return new Date(created + ttlMinutes * 60_000).toISOString();
}

export { sanitizeSearchTerm };

/** C6: a bare `YYYY-MM-DD` upper bound includes that whole day. */
function inclusiveUpperBound(to: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(to) ? `${to}T23:59:59.999Z` : to;
}

/** Round a KES amount to 2 decimals. */
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Checkout + order-history + admin order management for the storefront.
 *
 * Uses the privileged service-role Supabase client (`this.supabase.client`,
 * RLS-bypassing), so ownership is enforced IN CODE: every customer-facing read
 * and write is scoped through the caller's `customers.id`, resolved from the
 * JWT's `auth_user_id`.
 *
 * ATOMICITY: the Supabase JS client cannot run a multi-statement transaction, so
 * `checkout()` delegates the whole thing to the `place_order` Postgres RPC
 * (migration 0008, extended with stock enforcement in 0020). One transaction
 * covers the cart lock, stock check, amount recomputation, promo validation,
 * order + items insert, stock deduction, promo-usage bump and cart clear — all
 * or nothing. This replaced an earlier best-effort insert/compensation sequence
 * that could orphan an order or lose a promo-usage update under concurrency.
 */
@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly email: EmailService,
    private readonly sms: SmsService,
    private readonly auditLog: AuditLogService,
    private readonly notifications: CustomerNotificationsService,
    private readonly config: ConfigService<Env, true>,
    private readonly cart: CartService,
    private readonly lenses: LensesService,
    private readonly templates: NotificationTemplatesService,
    private readonly delivery: DeliveryService,
  ) {}

  /** C8: cash on delivery offered unless `COD_ENABLED` is exactly 'false'. */
  private get codEnabled(): boolean {
    return this.config.get('COD_ENABLED', { infer: true })?.trim().toLowerCase() !== 'false';
  }

  /**
   * C8: optional `COD_MAX_KES` ceiling. Checked BEFORE `place_order` (which
   * reserves stock and spends promo uses) against the cart's own server-side
   * total plus the delivery fee `place_order` adds — the same figures it will
   * compute, so the check and the order agree.
   */
  private async assertWithinCodLimit(
    authUserId: string,
    deliveryOption: CheckoutDeliveryOption,
    choice: { county: string | null; stationId: string | null; sameDay: boolean },
  ): Promise<void> {
    const max = this.config.get('COD_MAX_KES', { infer: true });
    if (!max) return;
    const cart = await this.cart.getCart(authUserId);
    // Same fee place_order charges: SPEC-12 F `delivery_quote()` (0107), which
    // equals 0059's `delivery_fee_kes` when no zone applies.
    const { feeKes: shipping } = await this.delivery.quote({
      subtotalKes: Number(cart.subtotalKes ?? 0),
      option: deliveryOption,
      county: choice.county,
      stationId: choice.stationId,
      sameDay: choice.sameDay,
    });
    const total = round2(Number(cart.totalKes ?? 0) + shipping);
    if (total > max) {
      throw new BadRequestException({
        code: 'COD_LIMIT',
        message: `Cash on delivery is available for orders up to KES ${max.toFixed(2)}. Please pay with M-Pesa or card.`,
      });
    }
  }

  /** C5: minutes an unpaid order is held (ORDER_PAYMENT_TTL_MINUTES, default 60). */
  private get paymentTtlMinutes(): number {
    return Number(this.config.get('ORDER_PAYMENT_TTL_MINUTES', { infer: true }) ?? 60);
  }

  // ─── Checkout ──────────────────────────────────────────────────────────────

  /**
   * Place an order from the caller's current cart via the atomic `place_order`
   * Postgres RPC (migration 0008).
   *
   * The RPC runs the entire checkout in ONE transaction: it recomputes every
   * amount server-side from live product prices (subtotal, promo validation +
   * discount, 16% VAT on the post-discount base, flat shipping), inserts the
   * order + order_items, bumps promo usage atomically, and clears the cart —
   * all-or-nothing. This replaces the previous best-effort insert/compensation
   * sequence (which could orphan an order or lose a promo-usage update under
   * concurrency) and keeps every figure server-authoritative (S-1 fix): the
   * client supplies only the payment method, shipping address, delivery option,
   * and an optional promo code.
   */
  async checkout(
    authUserId: string,
    dto: CheckoutDto,
    channel: ClientChannel = 'web',
  ): Promise<CheckoutResultView> {
    // C8: cash on delivery is back (owner, 2026-12-07), behind `COD_ENABLED`
    // (default on). `place_order` places a COD order as `received` with
    // payment_status `pending` — it is fulfilled straight away, never expires,
    // and staff mark the cash collected (`markCodCollected`).
    // No promotions at launch: a code is refused up-front, before any stock
    // is reserved, rather than silently ignored (PROMO_CODES_ENABLED).
    if (dto.promoCode?.trim()) {
      assertPromoCodesEnabled(this.config.get('PROMO_CODES_ENABLED', { infer: true }) ?? '');
    }
    const isCod = dto.paymentMethod === CheckoutPaymentMethod.COD;
    if (isCod && !this.codEnabled) {
      throw new BadRequestException({
        code: 'COD_DISABLED',
        message: 'Cash on delivery is not available right now. Please pay with M-Pesa or card.',
      });
    }

    const customer = await this.resolveCustomer(authUserId);
    // The unpaid-order ceiling is about stock held by orders that may never
    // be paid; a COD order is a firm order in fulfilment, so it does not count.
    if (!isCod) await this.assertPendingOrderCapacity(customer.id);
    else await this.assertOpenCodOrderCapacity(customer.id);

    const deliveryOption = dto.deliveryOption ?? CheckoutDeliveryOption.DELIVERY;
    // Refuse pickup up-front with a stable code when the store has switched it
    // off (place_order enforces the same rule; this gives the nicer error).
    if (deliveryOption === CheckoutDeliveryOption.PICKUP) {
      computeDeliveryFee(await this.lenses.settingsRow(), 0, 'pickup');
    }
    // Which branch the customer collects from, checked before place_order
    // reserves any stock. Empty for every other option.
    const pickupBranch =
      deliveryOption === CheckoutDeliveryOption.PICKUP
        ? await this.resolvePickupBranch(dto.pickupBranchId, customer.id)
        : {};
    // SPEC-12 F: a station only with the station option, same-day only with
    // home delivery. place_order (delivery_quote) re-checks both and prices them.
    const stationId =
      deliveryOption === CheckoutDeliveryOption.STATION ? (dto.pickupStationId ?? null) : null;
    const sameDay = dto.sameDay === true;
    if (sameDay && deliveryOption !== CheckoutDeliveryOption.DELIVERY) {
      throw new BadRequestException({
        code: 'SAME_DAY_UNAVAILABLE',
        message: 'Same-day delivery is only available for home delivery.',
      });
    }
    if (isCod) {
      await this.assertWithinCodLimit(authUserId, deliveryOption, {
        county: dto.shippingAddress.county ?? null,
        stationId,
        sameDay,
      });
    }
    const shipping = {
      name: dto.shippingAddress.name,
      phone: dto.shippingAddress.phone,
      address: dto.shippingAddress.address,
      city: dto.shippingAddress.city,
      county: dto.shippingAddress.county,
      postal: dto.shippingAddress.postal ?? null,
      deliveryOption,
      // The branch id and name sit beside the free-text "Collect at …"
      // address, so fulfilment and the apps can read the branch as a fact.
      ...pickupBranch,
    };

    const promoCode = dto.promoCode?.trim() ? dto.promoCode.trim() : null;

    // Atomic checkout. place_order RAISEs readable, user-facing messages for
    // validation failures (empty cart, unavailable items, invalid/expired/
    // capped promo); surface them to the caller as 400s.
    const { data: placed, error } = await this.supabase.client.rpc('place_order', {
      p_customer_id: customer.id,
      p_payment_method: dto.paymentMethod,
      p_shipping: shipping,
      p_delivery_option: deliveryOption,
      p_promo_code: promoCode,
      // SPEC-12 F (0107): sent only when a station or same-day was chosen, so
      // a plain checkout makes exactly the call it always did.
      ...(stationId || sameDay ? { p_delivery: { stationId, sameDay } } : {}),
    });
    if (error) {
      throw this.checkoutError(error);
    }

    // place_order RETURNS a single `orders` row; the JS client may surface it as
    // the object or a one-element array depending on typing — handle both.
    const placedRow = (Array.isArray(placed) ? placed[0] : placed) as { id: string } | null;
    if (!placedRow?.id) {
      throw new InternalServerErrorException('Checkout did not return an order.');
    }
    const orderId = placedRow.id;

    // Attribution (SPEC-11 B-2). `web` is the column default, so only a mobile
    // checkout needs a write — the storefront's path is exactly what it was.
    if (channel !== 'web') await this.recordSource(orderId, channel);

    // Re-read the full detail for a consistent response shape (also enforces
    // ownership, though we just created it).
    const detail = await this.getOrderDetail(authUserId, orderId);

    // Every accepted order now waits on the Payments module to confirm the
    // M-Pesa/Pesapal charge. The COD branch that used to sit here returned
    // `requiresPayment: false, status: 'confirmed'` — an unpaid order already
    // in the fulfilment queue — and went with the method itself (E6).
    const payment: PaymentInstruction = isCod
      ? {
          method: dto.paymentMethod,
          requiresPayment: false,
          status: 'confirmed',
          orderId,
          amountKes: detail.totalKes,
          message: `Order placed — pay KES ${detail.totalKes.toFixed(2)} on delivery.`,
        }
      : {
          method: dto.paymentMethod,
          requiresPayment: true,
          status: 'pending_payment',
          orderId,
          amountKes: detail.totalKes,
          message:
            'Order created. Initiate payment via the Payments endpoint to confirm this order.',
        };

    // ── Best-effort confirmation notifications (never block / fail checkout) ──
    void this.sendOrderConfirmation(detail, customer);
    void this.notifications.notifyTemplate(
      customer.id,
      'order',
      'order.placed',
      { order_number: detail.orderNumber },
      `/orders/${orderId}/tracking`,
    );

    return { order: detail, payment };
  }

  /**
   * C5: refuses a checkout while the customer already holds
   * {@link maxPendingOrders} unpaid orders. Orders past their TTL do not count:
   * they are cancelled by the next expiry sweep, and a customer should not be
   * blocked for up to a cron interval by an order that is already dead.
   */
  private async assertPendingOrderCapacity(customerId: string): Promise<void> {
    const cutoff = new Date(Date.now() - this.paymentTtlMinutes * 60_000).toISOString();
    const { count, error } = await this.supabase.client
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('customer_id', customerId)
      .eq('status', OrderStatus.PENDING_PAYMENT)
      .gt('created_at', cutoff);
    if (error) throw toHttpException(error);
    const limit = maxPendingOrders();
    if ((count ?? 0) >= limit) {
      throw new ConflictException({
        code: TOO_MANY_PENDING_ORDERS,
        message:
          `You already have ${count} unpaid orders. Please pay for one of them (or let it expire) ` +
          'before placing another.',
      });
    }
  }

  /**
   * Review fix (b7debde #6): refuses a COD checkout while the customer already
   * holds {@link maxOpenCodOrders} COD orders in fulfilment whose cash has not
   * been collected.
   */
  private async assertOpenCodOrderCapacity(customerId: string): Promise<void> {
    const { count, error } = await this.supabase.client
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('customer_id', customerId)
      .eq('payment_method', 'cod')
      .eq('payment_status', 'pending')
      .in('status', [...OPEN_COD_STATUSES]);
    if (error) throw toHttpException(error);
    const limit = maxOpenCodOrders();
    if ((count ?? 0) >= limit) {
      throw new ConflictException({
        code: TOO_MANY_OPEN_COD_ORDERS,
        message:
          `You already have ${count} cash-on-delivery orders awaiting delivery. Please wait for ` +
          'one to be delivered, or pay with M-Pesa or card.',
      });
    }
  }

  /**
   * The branch a pickup order is collected from, as the fields stored in the
   * order's `shipping` jsonb (`pickupBranchId`, `pickupBranchName`).
   *
   * A client that names a branch must name an active one: an unknown or
   * closed branch is refused with `PICKUP_BRANCH_UNAVAILABLE` before
   * `place_order` reserves stock. An older client that sends no id is still
   * accepted exactly as before (the branch survives only as the free-text
   * address) and logged, so we can see when it is safe to make the id required.
   */
  private async resolvePickupBranch(
    branchId: string | undefined,
    customerId: string,
  ): Promise<{ pickupBranchId?: string; pickupBranchName?: string }> {
    if (!branchId) {
      this.logger.warn(
        `Pickup checkout without pickupBranchId (customer ${customerId}); accepted as an older client.`,
      );
      return {};
    }
    const { data, error } = await this.supabase.client
      .from('branches')
      .select('id, name, is_active')
      .eq('id', branchId)
      .maybeSingle();
    if (error) throw toHttpException(error);
    const branch = data as { id: string; name: string; is_active: boolean } | null;
    if (!branch || !branch.is_active) {
      throw new BadRequestException({
        code: PICKUP_BRANCH_UNAVAILABLE,
        message: 'That branch is not taking collections right now. Please choose another branch.',
      });
    }
    return { pickupBranchId: branch.id, pickupBranchName: branch.name };
  }

  /**
   * Stamps the channel on a freshly placed order.
   *
   * Best-effort by design. `place_order` has already committed, so a failure
   * here must not turn a placed order into an error response — the customer
   * would retry and place it twice. The order simply keeps the column default
   * (`web`), which under-counts the app by one rather than corrupting anything.
   */
  private async recordSource(orderId: string, source: ClientChannel): Promise<void> {
    const { error } = await this.supabase.client
      .from('orders')
      .update({ source })
      .eq('id', orderId);
    if (error) {
      this.logger.warn(`Could not record source=${source} on order ${orderId}: ${error.message}`);
    }
  }

  /**
   * Maps a `place_order` failure onto the right HTTP error.
   *
   * F-02: the stock guard raises a machine-readable
   * `insufficient_stock:<product>:<wanted>:<available>` so the storefront can
   * tell the customer which item is short and by how much. That is a conflict
   * with the current state of the world, not a malformed request, so it is a
   * 409 — the storefront retries it by adjusting the cart, not by re-sending.
   * Every other RAISE in the function is already a readable validation message
   * and stays a 400.
   */
  private checkoutError(error: { message: string; code?: string | null }): HttpException {
    const message = error.message ?? '';
    // Only `place_order`'s own RAISEs (P0001) are written for customers. Any
    // other database error — a bad value, a broken constraint, an outage — goes
    // through the shared mapper, which keeps internals out of the response.
    if (error.code !== 'P0001' && !message.includes('insufficient_stock')) {
      return toHttpException(error);
    }
    const match = /^insufficient_stock:(.*):(\d+):(\d+)$/.exec(message.trim());
    if (!match) {
      // The bare `insufficient_stock` from deduct_stock_fifo means stock moved
      // between the check and the deduction — a genuine race, not a client
      // error. Same status, generic copy.
      if (message.includes('insufficient_stock')) {
        return new ConflictException(
          'Some items in your cart just went out of stock. Please review your cart and try again.',
        );
      }
      return new BadRequestException(message);
    }

    const [, name, wanted, available] = match;
    const detail =
      Number(available) === 0
        ? `"${name}" is out of stock.`
        : `Only ${available} of "${name}" left — you asked for ${wanted}.`;

    return new ConflictException(`${detail} Please update your cart and try again.`);
  }

  // ─── Customer reads ──────────────────────────────────────────────────────

  /** The caller's own order history (paginated, newest first). */
  async listMyOrders(
    authUserId: string,
    query: ListOrdersQueryDto,
  ): Promise<PaginatedOrders<OrderSummaryView>> {
    const customer = await this.resolveCustomer(authUserId);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const { data, error, count } = await this.supabase.client
      .from('orders')
      .select(
        'id, order_number, status, payment_status, payment_method, total_kes, discount_kes, refunded_kes, created_at, order_items(quantity, lens_selection, lens_price_kes, product:products(name, images))',
        { count: 'exact' },
      )
      .eq('customer_id', customer.id)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to);
    if (error) throw toHttpException(error);

    const rows = (data ?? []) as unknown as Array<
      OrderRow & { order_items: (SummaryLineRow & ThumbnailItemRow)[] | null }
    >;
    // Order cards: a thumbnail (the first line's first product image) and the
    // lines with their lens choice and lens price, frozen at checkout.
    const summaries = rows.map((r) => ({
      ...this.toSummary(r),
      image: resolveFirstImage(r.order_items),
      lines: summaryLines(r.order_items),
    }));
    return this.paginate(summaries, page, pageSize, count ?? summaries.length);
  }

  /** Full detail for one of the caller's orders. 404 if not theirs. */
  async getOrderDetail(authUserId: string, orderId: string): Promise<OrderDetailView> {
    const customer = await this.resolveCustomer(authUserId);

    const { data, error } = await this.supabase.client
      .from('orders')
      .select(
        `
        id, order_number, status, payment_status, payment_method,
        subtotal_kes, discount_kes, vat_kes, shipping_kes, total_kes, refunded_kes,
        promo_code, shipping, notes, payment_reference, created_at, customer_id,
        same_day_delivery,
        delivery_zone:delivery_zones ( id, name ),
        pickup_station:pickup_stations ( id, name, address, provider ),
        order_items (
          id, product_id, quantity, unit_price_kes, lens_option, lens_selection, lens_price_kes,
          product:products ( id, slug, name, brand, images )
        )
        `,
      )
      .eq('id', orderId)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Order not found.');

    const row = data as unknown as OrderDetailRow;
    // Ownership enforced in code (service-role bypasses RLS).
    if (row.customer_id !== customer.id) {
      throw new NotFoundException('Order not found.');
    }

    return this.toDetail(row);
  }

  /**
   * Status timeline for one of the caller's orders. Maps the `order_status`
   * enum onto the Received → Processing → Dispatched → Delivered stages (W-2
   * fix). Cancelled orders are flagged and light no further stages.
   */
  async getTracking(authUserId: string, orderId: string): Promise<OrderTrackingView> {
    const customer = await this.resolveCustomer(authUserId);

    const { data, error } = await this.supabase.client
      .from('orders')
      .select('id, order_number, status, payment_status, customer_id, shipping')
      .eq('id', orderId)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Order not found.');

    const row = data as {
      id: string;
      order_number: string;
      status: string;
      payment_status: string;
      customer_id: string;
      shipping: unknown;
    };
    if (row.customer_id !== customer.id) {
      throw new NotFoundException('Order not found.');
    }

    const cancelled = row.status === OrderStatus.CANCELLED;
    const currentIndex = cancelled ? -1 : (STATUS_TO_STAGE_INDEX[row.status] ?? -1);

    // SPEC-12 A: real per-stage dates from order_status_history.
    const historyRows = await this.loadStatusHistory(row.id);
    const reachedAt = firstReachedAt(historyRows);

    const pickup = isBranchPickup(row.shipping);
    const stages: TrackingStageView[] = TRACKING_STAGES.map((stage, idx) => {
      const completed = !cancelled && idx <= currentIndex;
      return {
        key: stage.key,
        label: (pickup && PICKUP_STAGE_LABELS[stage.key]) || stage.label,
        completed,
        current: !cancelled && idx === currentIndex,
        at: completed ? (reachedAt[stage.key] ?? null) : null,
      };
    });

    return {
      orderId: row.id,
      orderNumber: row.order_number,
      status: row.status,
      paymentStatus: row.payment_status,
      cancelled,
      stages,
      history: toCustomerHistory(historyRows),
    };
  }

  /**
   * SPEC-12 A: the order's `order_status_history` rows (migration 0098). Best
   * effort: if the table is missing (API deployed before the migration) or the
   * read fails, tracking still answers, just without dates.
   */
  private async loadStatusHistory(orderId: string): Promise<StatusHistoryRow[]> {
    const { data, error } = await this.supabase.client
      .from('order_status_history')
      .select('id, from_status, to_status, changed_at, actor_type, actor_id, note')
      .eq('order_id', orderId)
      .order('changed_at', { ascending: true })
      .limit(200);
    if (error) {
      this.logger.warn(`Could not load status history for order ${orderId}: ${error.message}`);
      return [];
    }
    return (data ?? []) as StatusHistoryRow[];
  }

  /** SPEC-12 A: history for the admin order page, with staff names resolved. */
  private async lookupStatusHistory(orderId: string): Promise<AdminOrderStatusHistoryView[]> {
    const rows = sortHistory(await this.loadStatusHistory(orderId));
    const staffIds = [
      ...new Set(
        rows.filter((r) => r.actor_type === 'staff' && r.actor_id).map((r) => r.actor_id!),
      ),
    ];
    const names = new Map<string, string>();
    if (staffIds.length > 0) {
      const { data, error } = await this.supabase.client
        .from('staff_users')
        .select('auth_user_id, full_name')
        .in('auth_user_id', staffIds);
      if (error) {
        this.logger.warn(`Could not resolve staff names for order ${orderId}: ${error.message}`);
      }
      for (const s of (data ?? []) as { auth_user_id: string; full_name: string }[]) {
        names.set(s.auth_user_id, s.full_name);
      }
    }
    return rows.map((r) => ({
      id: r.id,
      fromStatus: r.from_status,
      status: r.to_status,
      at: r.changed_at,
      actorType: r.actor_type,
      actorId: r.actor_id,
      actorName: r.actor_type === 'staff' && r.actor_id ? (names.get(r.actor_id) ?? null) : null,
      note: r.note,
    }));
  }

  // ─── Admin ────────────────────────────────────────────────────────────────

  /**
   * Admin order list with optional status / payment filters + pagination.
   *
   * R1 1b (branch scoping): a branch-scoped caller (`user.branchId` set) only
   * ever sees orders assigned to their branch. `orders.branch_id` is nullable
   * (orders carry no fulfilment branch today — see migration
   * 0020_checkout_stock_enforcement.sql), so this also means a branch-scoped
   * caller does not see unassigned orders; that is intentional, not a gap to
   * fix here.
   */
  async adminListOrders(
    query: AdminListOrdersQueryDto,
    user: AuthUser,
  ): Promise<PaginatedOrders<AdminOrderSummaryView>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const search = await this.resolveSearch(query.search);
    if (search === 'nothing') return this.paginate([], page, pageSize, 0);

    const { data, error, count } = await this.adminOrdersQuery(query, user, search).range(from, to);
    if (error) throw toHttpException(error);

    const summaries = this.toAdminSummaries(data);
    return this.paginate(summaries, page, pageSize, count ?? summaries.length);
  }

  /**
   * C6: `GET /admin/orders/export` — the list's filters (and branch scope) as
   * CSV, newest first, at most {@link ORDER_EXPORT_MAX_ROWS} rows. PostgREST
   * caps one response (1000 rows by default), so it pages through.
   */
  async adminExportOrdersCsv(query: AdminListOrdersQueryDto, user: AuthUser): Promise<string> {
    const rows: AdminOrderSummaryView[] = [];
    const chunk = 1000;
    const search = await this.resolveSearch(query.search);
    for (let offset = 0; search !== 'nothing' && offset < ORDER_EXPORT_MAX_ROWS; offset += chunk) {
      const { data, error } = await this.adminOrdersQuery(query, user, search, false).range(
        offset,
        Math.min(offset + chunk, ORDER_EXPORT_MAX_ROWS) - 1,
      );
      if (error) throw toHttpException(error);
      const page = this.toAdminSummaries(data);
      rows.push(...page);
      if (page.length < chunk) break;
    }

    return csvDocument(
      [
        'order_number',
        'created_at',
        'status',
        'payment_status',
        'payment_method',
        'total_kes',
        'discount_kes',
        'refunded_kes',
        'item_count',
        'customer_name',
        'customer_email',
        'customer_phone',
        'order_id',
      ],
      rows.map((r) => [
        r.orderNumber,
        r.createdAt,
        r.status,
        r.paymentStatus,
        r.paymentMethod,
        r.totalKes,
        r.discountKes,
        r.refundedKes,
        r.itemCount,
        r.customer?.fullName,
        r.customer?.email,
        r.customer?.phone,
        r.id,
      ]),
    );
  }

  /**
   * Resolves the free-text search ahead of the query (see
   * {@link adminOrdersQuery}). `'nothing'` when only grammar characters were
   * typed, so the caller can answer an empty page without a query.
   */
  private async resolveSearch(
    raw: string | undefined,
  ): Promise<{ term: string; customerIds: string[] } | null | 'nothing'> {
    const term = sanitizeSearchTerm(raw);
    if (!term) return raw && raw.trim() ? 'nothing' : null;
    return { term, customerIds: await this.searchCustomerIds(term) };
  }

  /**
   * Shared filter builder for the admin list and export. Deliberately NOT
   * async: a PostgREST builder is a thenable, so returning it from an async
   * function would run the query before the caller could add `.range()`.
   *
   * SEARCH (C6) covers the order number and the customer's name, email and
   * phone. The customer columns live on another table and PostgREST cannot OR
   * across an embed, so matching customers are resolved first (bounded) and
   * folded in as `customer_id.in.(…)`. Phone matching uses the last nine
   * digits, so `0712 345 678`, `+254712345678` and `712345678` all find the
   * same customer whatever format their row was saved in.
   */
  private adminOrdersQuery(
    query: AdminListOrdersQueryDto,
    user: AuthUser,
    search: { term: string; customerIds: string[] } | null,
    withCount = true,
  ) {
    let builder = this.supabase.client
      .from('orders')
      .select(
        `
        id, order_number, status, payment_status, payment_method,
        total_kes, discount_kes, refunded_kes, created_at,
        order_items(quantity),
        customer:customers!customer_id ( id, email, full_name, phone )
        `,
        withCount ? { count: 'exact' } : undefined,
      )
      .order('created_at', { ascending: false })
      // Tie-breaker so offset pages and export chunks neither repeat nor skip.
      .order('id', { ascending: false });

    if (user.branchId) builder = builder.eq('branch_id', user.branchId);
    if (query.status) builder = builder.eq('status', query.status);
    if (query.paymentStatus) {
      builder = builder.eq('payment_status', query.paymentStatus);
    }
    if (query.paymentMethod) {
      builder = builder.eq('payment_method', query.paymentMethod);
    }
    if (query.from) builder = builder.gte('created_at', query.from);
    if (query.to) builder = builder.lte('created_at', inclusiveUpperBound(query.to));

    if (search) {
      const clauses = [`order_number.ilike.*${search.term}*`];
      if (search.customerIds.length > 0) {
        clauses.push(`customer_id.in.(${search.customerIds.join(',')})`);
      }
      builder = builder.or(clauses.join(','));
    }

    return builder;
  }

  /** Customer ids whose name, email or phone matches `term` (max 200). */
  private async searchCustomerIds(term: string): Promise<string[]> {
    const clauses = [`full_name.ilike.*${term}*`, `email.ilike.*${term}*`];
    const digits = term.replace(/\D/g, '');
    if (digits.length >= 6) clauses.push(`phone.ilike.*${digits.slice(-9)}*`);

    const { data, error } = await this.supabase.client
      .from('customers')
      .select('id')
      .or(clauses.join(','))
      .limit(200);
    if (error) throw toHttpException(error);
    return ((data ?? []) as { id: string }[]).map((r) => r.id);
  }

  private toAdminSummaries(data: unknown): AdminOrderSummaryView[] {
    const rows = (data ?? []) as Array<
      OrderRow & {
        order_items: { quantity: number }[] | null;
        customer: {
          id: string;
          email: string | null;
          full_name: string | null;
          phone: string | null;
        } | null;
      }
    >;

    return rows.map((r) => ({
      ...this.toSummary(r),
      customer: r.customer
        ? {
            id: r.customer.id,
            email: r.customer.email,
            fullName: r.customer.full_name,
            phone: r.customer.phone,
          }
        : null,
    }));
  }

  /**
   * Move an order through the fulfilment workflow. Validates the transition,
   * persists the new status (and optional note), and fires best-effort SMS +
   * email when the order is dispatched or delivered.
   *
   * R1 1b (branch scoping): a branch-scoped caller cannot advance an order
   * outside their own branch — 404 rather than 403, matching the "don't
   * confirm existence of what you can't see" convention this endpoint already
   * used for a genuinely missing order.
   */
  async adminUpdateStatus(
    orderId: string,
    dto: AdminOrderStatusDto,
    user: AuthUser,
  ): Promise<OrderDetailView> {
    const { data: current, error: readError } = await this.supabase.client
      .from('orders')
      .select('id, status, notes, customer_id, branch_id')
      .eq('id', orderId)
      .maybeSingle();
    if (readError) throw toHttpException(readError);
    if (!current) throw new NotFoundException('Order not found.');
    if (user.branchId && (current as { branch_id: string | null }).branch_id !== user.branchId) {
      throw new NotFoundException('Order not found.');
    }

    const currentStatus = (current as { status: OrderStatus }).status;
    const nextStatus = dto.status;

    if (nextStatus !== currentStatus) {
      const allowed = STATUS_TRANSITIONS[currentStatus] ?? [];
      if (!allowed.includes(nextStatus)) {
        throw new BadRequestException(
          `Illegal status transition: ${currentStatus} → ${nextStatus}.`,
        );
      }
    }

    const existingNotes = (current as { notes: string | null }).notes;
    const mergedNotes = dto.note
      ? [existingNotes, dto.note].filter(Boolean).join('\n')
      : existingNotes;

    // Conditional on the status we validated the transition against: the
    // expiry cron (or a concurrent cancel) may have moved the order since the
    // read above, and an unconditional write would resurrect it.
    const updated = await this.writeAdminStatus(
      orderId,
      currentStatus,
      nextStatus,
      mergedNotes,
      user.id,
      dto.note?.trim() || null,
    );
    if (!updated) {
      throw new ConflictException({
        code: 'ORDER_STATE_CHANGED',
        message: 'This order changed while you were editing it. Reload and try again.',
      });
    }

    // Re-read the full detail via the admin path (no ownership requirement).
    // H-2 FIX: use the variant that returns contact details explicitly rather
    // than stashing them as a hidden property on the view object.
    const { detail, contact } = await this.adminGetOrderDetailWithContact(orderId, user);

    await this.auditLog.record({
      actor: user,
      action: 'orders.status_change',
      resourceType: 'orders',
      resourceId: orderId,
      metadata: { from: currentStatus, to: nextStatus },
    });

    if (nextStatus === OrderStatus.DISPATCHED || nextStatus === OrderStatus.DELIVERED) {
      void this.sendStatusUpdate(detail, contact);
    }

    if (NOTIFIED_ORDER_STATUSES.has(nextStatus) && nextStatus !== currentStatus) {
      const customerId = (current as { customer_id: string }).customer_id;
      void this.notifications.notifyTemplate(
        customerId,
        'order',
        `order.status.${nextStatus}`,
        { order_number: detail.orderNumber },
        `/orders/${orderId}/tracking`,
      );
    }

    return detail;
  }

  /**
   * SPEC-12 A: the conditional status write, through `admin_set_order_status`
   * (0098) so the history trigger records the staff member as the actor.
   * Falls back to the plain conditional update when the function is missing
   * (API deployed before the migration). Returns false when the order is no
   * longer at `expected`.
   */
  private async writeAdminStatus(
    orderId: string,
    expected: OrderStatus,
    next: OrderStatus,
    notes: string | null,
    actorId: string,
    note: string | null,
  ): Promise<boolean> {
    const { data, error } = await this.supabase.client.rpc('admin_set_order_status', {
      p_order_id: orderId,
      p_expected: expected,
      p_next: next,
      p_notes: notes,
      p_actor_id: actorId,
      p_note: note,
    });
    if (!error) return data === true;
    if (!isUnknownFunctionError(error)) throw toHttpException(error);

    this.logger.warn('admin_set_order_status is missing (migration 0098 not applied?).');
    const { data: rows, error: updateError } = await this.supabase.client
      .from('orders')
      .update({ status: next, notes })
      .eq('id', orderId)
      .eq('status', expected)
      .select('id');
    if (updateError) throw toHttpException(updateError);
    return (rows ?? []).length > 0;
  }

  /**
   * C8: staff record that the cash for a cash-on-delivery order was collected.
   * `payment_status` → `paid`, `payment_reference` → `COD-<order_number>`
   * (also appended to the order notes and kept in the audit log).
   *
   * Allowed at any non-cancelled status (the order may already be marked
   * `delivered` — the admin UI then asks "Cash collected?"). Guarded update, so
   * a double click answers 409 instead of writing twice. Branch-scoped like
   * every other admin order mutation: out-of-branch is a 404.
   */
  async markCodCollected(
    orderId: string,
    note: string | undefined,
    user: AuthUser,
  ): Promise<OrderDetailView> {
    const { data: current, error: readError } = await this.supabase.client
      .from('orders')
      .select('id, order_number, status, payment_status, payment_method, notes, branch_id')
      .eq('id', orderId)
      .maybeSingle();
    if (readError) throw toHttpException(readError);
    const row = current as {
      id: string;
      order_number: string;
      status: string;
      payment_status: string;
      payment_method: string | null;
      notes: string | null;
      branch_id: string | null;
    } | null;
    if (!row || (user.branchId && row.branch_id !== user.branchId)) {
      throw new NotFoundException('Order not found.');
    }
    if (row.payment_method !== 'cod') {
      throw new BadRequestException({
        code: 'NOT_COD',
        message: 'Only cash-on-delivery orders can be marked as cash collected.',
      });
    }
    if (row.status === OrderStatus.CANCELLED) {
      throw new ConflictException('This order was cancelled.');
    }
    if (row.payment_status === 'paid') {
      throw new ConflictException({
        code: 'ALREADY_PAID',
        message: 'Cash for this order has already been recorded.',
      });
    }

    const receipt = `COD-${row.order_number}`;
    const line = `Cash collected (${receipt})${note?.trim() ? `: ${note.trim()}` : ''}`;
    const collect = (patch: Record<string, unknown>) =>
      this.supabase.client
        .from('orders')
        .update(patch)
        .eq('id', orderId)
        .eq('payment_method', 'cod')
        .neq('status', OrderStatus.CANCELLED) // never mark a cancelled order paid
        .neq('payment_status', 'paid')
        .select('id');
    const patch: Record<string, unknown> = {
      payment_status: 'paid',
      payment_reference: receipt,
      notes: [row.notes, line].filter(Boolean).join('\n'),
    };
    let { data: updated, error: updateError } = await collect(patch);
    if (updateError && isUnknownColumnError(updateError)) {
      // API deployed before migration 0051: the receipt is still in the notes.
      this.logger.warn('orders.payment_reference is missing (migration 0051 not applied?).');
      delete patch.payment_reference;
      ({ data: updated, error: updateError } = await collect(patch));
    }
    if (updateError) throw toHttpException(updateError);
    if (!updated || updated.length === 0) {
      throw new ConflictException({
        code: 'ALREADY_PAID',
        message: 'Cash for this order has already been recorded (or the order was cancelled).',
      });
    }

    await this.auditLog.record({
      actor: user,
      action: 'orders.cod_collected',
      resourceType: 'orders',
      resourceId: orderId,
      before: { payment_status: row.payment_status },
      after: { payment_status: 'paid' },
      metadata: { receipt, note: note?.trim() || null },
    });

    const { detail } = await this.adminGetOrderDetailWithContact(orderId, user);
    return detail;
  }

  /**
   * Full detail for any order (admin; no per-customer ownership check).
   * Branch-scoped for Branch Manager/Staff — see `adminGetOrderDetailWithContact`.
   */
  async adminOrderDetail(orderId: string, user: AuthUser): Promise<AdminOrderDetailView> {
    const { detail, branch, mpesaRef, pesapalId } = await this.adminGetOrderDetailWithContact(
      orderId,
      user,
    );

    const [mpesaTransaction, pesapalTransaction, prescription, refunds, statusHistory] =
      await Promise.all([
        mpesaRef ? this.lookupMpesaTransaction(mpesaRef) : Promise.resolve(null),
        pesapalId ? this.lookupPesapalTransaction(pesapalId) : Promise.resolve(null),
        this.lookupOrderPrescription(detail.id),
        this.lookupRefunds(detail.id),
        this.lookupStatusHistory(detail.id),
      ]);

    return {
      ...detail,
      branch,
      mpesaTransaction,
      pesapalTransaction,
      prescription,
      refunds,
      statusHistory,
    };
  }

  /**
   * Wave 4 (0091): manual refunds recorded against the order, oldest first.
   * Best effort — a failure leaves the list empty rather than failing the page
   * (the refunded total still comes from the order row).
   */
  private async lookupRefunds(orderId: string): Promise<AdminOrderRefundView[]> {
    const { data, error } = await this.supabase.client
      .from('order_refunds')
      .select('id, amount_kes, method, reference, note, refunded_at, recorded_by_role, created_at')
      .eq('order_id', orderId)
      .order('refunded_at', { ascending: true });
    if (error) {
      this.logger.warn(`Could not load refunds for order ${orderId}: ${error.message}`);
      return [];
    }
    return (
      (data ?? []) as Array<{
        id: string;
        amount_kes: number | string;
        method: string;
        reference: string | null;
        note: string | null;
        refunded_at: string;
        recorded_by_role: string | null;
        created_at: string;
      }>
    ).map((r) => ({
      id: r.id,
      amountKes: Number(r.amount_kes),
      method: r.method,
      reference: r.reference,
      note: r.note,
      refundedAt: r.refunded_at,
      recordedByRole: r.recorded_by_role,
      createdAt: r.created_at,
    }));
  }

  /** The most recent prescription linked to the order, when there is one. */
  private async lookupOrderPrescription(
    orderId: string,
  ): Promise<AdminOrderPrescriptionView | null> {
    const { data, error } = await this.supabase.client
      .from('prescriptions')
      .select('id, status, created_at, file_url')
      .eq('order_id', orderId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) return null;
    const row = data as { id: string; status: string; created_at: string; file_url: string | null };
    const path = row.file_url ? row.file_url.split('?')[0] : '';
    const fileName = path ? decodeURIComponent(path.split('/').pop() ?? '') || null : null;
    return { id: row.id, status: row.status, createdAt: row.created_at, fileName, notes: null };
  }

  /** Looks up the matched M-Pesa transaction for a reference, when one exists. */
  private async lookupMpesaTransaction(
    mpesaRef: string,
  ): Promise<OrderPaymentTransactionView | null> {
    const { data } = await this.supabase.client
      .from('mpesa_transactions')
      .select('mpesa_ref, amount_kes, customer_phone, status, received_at')
      .eq('mpesa_ref', mpesaRef)
      .maybeSingle();
    if (!data) return null;
    const row = data as {
      mpesa_ref: string;
      amount_kes: number;
      customer_phone: string | null;
      status: string;
      received_at: string;
    };
    return {
      reference: row.mpesa_ref,
      amountKes: Number(row.amount_kes),
      phone: row.customer_phone,
      status: row.status,
      receivedAt: row.received_at,
    };
  }

  /** Looks up the matched Pesapal transaction for an order id, when one exists. */
  private async lookupPesapalTransaction(
    pesapalOrderId: string,
  ): Promise<OrderPaymentTransactionView | null> {
    const { data } = await this.supabase.client
      .from('pesapal_transactions')
      .select('pesapal_order_id, amount_kes, status, received_at')
      .eq('pesapal_order_id', pesapalOrderId)
      .maybeSingle();
    if (!data) return null;
    const row = data as {
      pesapal_order_id: string;
      amount_kes: number | null;
      status: string;
      received_at: string;
    };
    return {
      reference: row.pesapal_order_id,
      amountKes: Number(row.amount_kes ?? 0),
      // Pesapal's IPN doesn't carry a payer phone the way Daraja's does.
      phone: null,
      status: row.status,
      receivedAt: row.received_at,
    };
  }

  // ─── Internals ─────────────────────────────────────────────────────────────

  /**
   * Resolve the caller's `customers` row from the JWT `auth_user_id`.
   *
   * CRITICAL: the JWT `user.id` equals `customers.auth_user_id`, NOT
   * `customers.id`. Orders reference `customers.id`, so we must translate.
   */
  private async resolveCustomer(authUserId: string): Promise<{
    id: string;
    email: string | null;
    full_name: string | null;
    phone: string | null;
  }> {
    const { data, error } = await this.supabase.client
      .from('customers')
      .select('id, email, full_name, phone')
      .eq('auth_user_id', authUserId)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) {
      throw new NotFoundException('No customer profile for the current user.');
    }
    return data as {
      id: string;
      email: string | null;
      full_name: string | null;
      phone: string | null;
    };
  }

  // H-2 FIX: explicit contact shape returned alongside the view so that
  // sendStatusUpdate never needs to reach inside the view via a type cast.
  //
  // R1 1b (branch scoping): `user` is required (not optional) precisely so a
  // caller can't be added later without remembering to thread it through —
  // both call sites (adminOrderDetail, adminUpdateStatus's re-read) always
  // have an authenticated caller.
  private async adminGetOrderDetailWithContact(
    orderId: string,
    user: AuthUser,
  ): Promise<{
    detail: OrderDetailView;
    contact: { email: string | null; phone: string | null } | null;
    branch: { id: string; name: string } | null;
    mpesaRef: string | null;
    pesapalId: string | null;
  }> {
    const { data, error } = await this.supabase.client
      .from('orders')
      .select(
        `
        id, order_number, status, payment_status, payment_method,
        subtotal_kes, discount_kes, vat_kes, shipping_kes, total_kes, refunded_kes,
        promo_code, shipping, notes, payment_reference, created_at, customer_id, branch_id,
        mpesa_ref, pesapal_id, same_day_delivery,
        delivery_zone:delivery_zones ( id, name ),
        pickup_station:pickup_stations ( id, name, address, provider ),
        customer:customers!customer_id ( id, email, full_name, phone ),
        branch:branches ( id, name ),
        order_items (
          id, product_id, quantity, unit_price_kes, lens_option, lens_selection, lens_price_kes,
          product:products ( id, slug, name, brand, images )
        )
        `,
      )
      .eq('id', orderId)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Order not found.');

    const row = data as unknown as OrderDetailRow & {
      branch_id: string | null;
      mpesa_ref: string | null;
      pesapal_id: string | null;
      customer: {
        id: string;
        email: string | null;
        full_name: string | null;
        phone: string | null;
      } | null;
      branch: { id: string; name: string } | null;
    };

    if (user.branchId && row.branch_id !== user.branchId) {
      throw new NotFoundException('Order not found.');
    }

    return {
      detail: this.toDetail(row),
      contact: row.customer ? { email: row.customer.email, phone: row.customer.phone } : null,
      branch: row.branch ?? null,
      mpesaRef: row.mpesa_ref,
      pesapalId: row.pesapal_id,
    };
  }

  /** Map a compact order row (+ joined items) to the summary view. */
  private toSummary(
    row: OrderRow & { order_items?: { quantity: number }[] | null },
  ): OrderSummaryView {
    const itemCount = (row.order_items ?? []).reduce((s, i) => s + (i.quantity ?? 0), 0);
    return {
      id: row.id,
      orderNumber: row.order_number,
      status: row.status,
      paymentStatus: row.payment_status,
      paymentMethod: row.payment_method ?? null,
      totalKes: Number(row.total_kes),
      discountKes: Number(row.discount_kes ?? 0),
      refundedKes: Number(row.refunded_kes ?? 0),
      itemCount,
      createdAt: row.created_at,
      expiresAt: orderExpiresAt(row, this.paymentTtlMinutes),
    };
  }

  /** Map a full order row (+ joined items + products) to the detail view. */
  private toDetail(row: OrderDetailRow): OrderDetailView {
    const items: OrderItemView[] = (row.order_items ?? []).map((it) => {
      const unitPriceKes = Number(it.unit_price_kes);
      return {
        id: it.id,
        productId: it.product_id,
        quantity: it.quantity,
        unitPriceKes,
        lineTotalKes: round2(unitPriceKes * it.quantity),
        lensOption: withoutLensKey(it.lens_option),
        lens: snapshotToView(it.lens_selection),
        lensPriceKes: Number(it.lens_price_kes ?? 0),
        product: it.product
          ? {
              id: it.product.id,
              slug: it.product.slug,
              name: it.product.name,
              brand: it.product.brand,
              image: it.product.images?.[0] ?? null,
            }
          : null,
      };
    });
    const itemCount = items.reduce((s, i) => s + i.quantity, 0);

    return {
      id: row.id,
      orderNumber: row.order_number,
      status: row.status,
      paymentStatus: row.payment_status,
      paymentMethod: row.payment_method ?? null,
      subtotalKes: Number(row.subtotal_kes),
      discountKes: Number(row.discount_kes ?? 0),
      vatKes: Number(row.vat_kes ?? 0),
      shippingKes: Number(row.shipping_kes ?? 0),
      totalKes: Number(row.total_kes),
      refundedKes: Number(row.refunded_kes ?? 0),
      promoCode: row.promo_code ?? null,
      shipping: row.shipping ?? null,
      notes: row.notes ?? null,
      paymentReference: row.payment_status === 'paid' ? (row.payment_reference ?? null) : null,
      delivery: toDeliveryView(row),
      itemCount,
      createdAt: row.created_at,
      expiresAt: orderExpiresAt(row, this.paymentTtlMinutes),
      items,
    };
  }

  /** Wrap a page of rows in the shared pagination envelope. */
  private paginate<T>(
    data: T[],
    page: number,
    pageSize: number,
    total: number,
  ): PaginatedOrders<T> {
    return {
      data,
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  /**
   * Best-effort order-confirmation email + SMS at checkout. Both notification
   * services no-op safely without credentials and never throw, but we still
   * guard with try/catch so a notification failure can never fail a placed order.
   */
  private async sendOrderConfirmation(
    order: OrderDetailView,
    customer: { email: string | null; phone: string | null },
  ): Promise<void> {
    const shipping = order.shipping as { phone?: string } | null;
    const phone = customer.phone ?? shipping?.phone ?? null;
    const vars = {
      order_number: order.orderNumber,
      total: order.totalKes.toFixed(2),
      items_rows: this.buildItemRowsHtml(order),
      subtotal: order.subtotalKes.toFixed(2),
      discount: order.discountKes.toFixed(2),
      vat: order.vatKes.toFixed(2),
      shipping: order.shippingKes.toFixed(2),
    };

    try {
      if (customer.email) {
        const msg = await this.templates.render('order.confirmation', 'email', vars);
        await this.email.sendEmail({
          to: customer.email,
          subject: msg.subject ?? '',
          html: msg.body,
          text: msg.text ?? undefined,
        });
      }
      if (phone) {
        const msg = await this.templates.render('order.confirmation', 'sms', vars);
        await this.sms.sendSms(phone, msg.body);
      }
    } catch (e) {
      this.logger.warn(
        `Order confirmation notification failed for ${order.orderNumber}: ${(e as Error).message}`,
      );
    }
  }

  /** Best-effort dispatch/delivery status notification to the customer. */
  private async sendStatusUpdate(
    order: OrderDetailView,
    // H-2 FIX: explicit parameter instead of hidden __customer property injection
    contact: { email: string | null; phone: string | null } | null,
  ): Promise<void> {
    const shipping = order.shipping as { phone?: string } | null;
    const phone = contact?.phone ?? shipping?.phone ?? null;
    const verb = order.status === OrderStatus.DELIVERED ? 'delivered' : 'dispatched';
    const key = `order.status.${verb}`;
    const vars = { order_number: order.orderNumber };

    try {
      if (contact?.email) {
        const msg = await this.templates.render(key, 'email', vars);
        await this.email.sendEmail({
          to: contact.email,
          subject: msg.subject ?? '',
          html: msg.body,
          text: msg.text ?? undefined,
        });
      }
      if (phone) {
        const msg = await this.templates.render(key, 'sms', vars);
        await this.sms.sendSms(phone, msg.body);
      }
    } catch (e) {
      this.logger.warn(
        `Status-update notification failed for ${order.orderNumber}: ${(e as Error).message}`,
      );
    }
  }

  /**
   * The item rows of the confirmation email's table (the `items_rows` template
   * variable). Built here because it repeats per item; every value is escaped.
   */
  private buildItemRowsHtml(order: OrderDetailView): string {
    return order.items
      .map(
        (i) =>
          `<tr><td>${escapeHtml(i.product?.name ?? i.productId)}</td><td>${i.quantity}</td><td>KES ${i.lineTotalKes.toFixed(2)}</td></tr>`,
      )
      .join('');
  }
}

// ─── Row shapes ────────────────────────────────────────────────────────────

/** Compact `orders` row shape for list/summary queries. */
interface OrderRow {
  id: string;
  order_number: string;
  status: string;
  payment_status: string;
  payment_method: string | null;
  total_kes: number;
  discount_kes: number | null;
  /** Wave 4 (0091): manual refunds recorded against the order. */
  refunded_kes?: number | string | null;
  created_at: string;
}

/** Full `orders` row shape (+ joined items + products) for detail queries. */
interface OrderDetailRow {
  id: string;
  order_number: string;
  status: string;
  payment_status: string;
  payment_method: string | null;
  subtotal_kes: number;
  discount_kes: number | null;
  vat_kes: number | null;
  shipping_kes: number | null;
  total_kes: number;
  refunded_kes?: number | string | null;
  promo_code: string | null;
  shipping: unknown | null;
  notes: string | null;
  payment_reference: string | null;
  created_at: string;
  customer_id: string;
  /** SPEC-12 F (0106). Optional so a row read without them still maps. */
  same_day_delivery?: boolean | null;
  delivery_zone?: { id: string; name: string } | null;
  pickup_station?: { id: string; name: string; address: string; provider: string } | null;
  order_items: Array<{
    id: string;
    product_id: string;
    quantity: number;
    unit_price_kes: number;
    lens_option: unknown | null;
    lens_selection?: unknown | null;
    lens_price_kes?: number | null;
    product: {
      id: string;
      slug: string;
      name: string;
      brand: string | null;
      images: string[] | null;
    } | null;
  }> | null;
}

/**
 * SPEC-12 F: how the order is fulfilled. The option is what checkout recorded
 * in `shipping.deliveryOption` (orders before it existed are home delivery);
 * zone, station and same-day are the columns `place_order` stored (0107).
 */
function toDeliveryView(row: OrderDetailRow): OrderDeliveryView {
  const recorded = (row.shipping as { deliveryOption?: unknown } | null)?.deliveryOption;
  const option: OrderDeliveryView['option'] =
    recorded === 'pickup' || recorded === 'station' ? recorded : 'delivery';
  return {
    option: row.pickup_station ? 'station' : option,
    zone: row.delivery_zone ? { id: row.delivery_zone.id, name: row.delivery_zone.name } : null,
    pickupStation: row.pickup_station
      ? {
          id: row.pickup_station.id,
          name: row.pickup_station.name,
          address: row.pickup_station.address,
          provider: row.pickup_station.provider,
        }
      : null,
    sameDay: row.same_day_delivery === true,
  };
}
