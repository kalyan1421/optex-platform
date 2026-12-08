import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { promoCodesEnabled } from '../../common/promo-codes';
import { csvDocument } from '../../common/csv';
import { maskPhone } from '../../common/redact';
import { isUnknownColumnError, toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import type { AuthUser } from '../../auth/auth-user';
import { EmailService } from '../notifications/email.service';
import { SmsService } from '../notifications/sms.service';
import { NotificationTemplatesService } from '../notifications/templates/notification-templates.service';
import {
  MpesaPushOutcomeUnknownException,
  MpesaService,
  type StkPushResponse,
  type StkQueryResponse,
} from './mpesa.service';
import {
  PesapalService,
  type PesapalSubmitResponse,
  type PesapalTransactionStatus,
} from './pesapal.service';
import {
  isMockMpesaId,
  isMockPesapalId,
  mockPesapalStatus,
  mockPesapalSubmit,
  mockReceipt,
  mockStkPushResponse,
  mockStkQuery,
} from './mock-payments';
import {
  ATTEMPT_POLL_MS,
  ATTEMPT_WAIT_MS,
  FINAL_TX_STATUSES,
  MAX_STK_DESTINATIONS_PER_ORDER,
  PAYMENT_ATTEMPT_WINDOW_SECONDS,
  TX_STATUS,
  type PaymentsMode,
  normalizeKenyanMsisdn,
  resolvePaymentsMode,
} from './payments.constants';
import {
  type AttemptClaim,
  classifyMpesaAttempt,
  classifyPesapalAttempt,
  inFlightMessage,
  parseAttemptClaim,
} from './payment-attempt';
import {
  AdminListPaymentsQueryDto,
  PaymentProviderFilter,
} from './dto/admin-list-payments-query.dto';
import { ReconcileProvider } from './dto/reconcile-payment.dto';
import type { ResolveAttentionDto } from './dto/resolve-attention.dto';
import {
  AdminPaymentView,
  MpesaStatusView,
  MpesaStkPushResult,
  PaginatedPayments,
  PesapalInitiateResult,
  PesapalStatusView,
  ReconcileResult,
  type MockCompleteResult,
  type PaymentsConfigView,
  type PaymentsNeedingAttentionView,
  type ResolveAttentionResult,
} from './dto/payment-views';

/** C5/C7: stable code clients branch on when an order can no longer be paid. */
export const ORDER_NOT_PAYABLE = 'ORDER_NOT_PAYABLE';

/**
 * `payment_status` values a confirmed payment may still be applied to. `paid`
 * is done; `refunded` was settled by a human and must not flip back.
 */
export const UNPAID_PAYMENT_STATUSES = ['pending', 'failed'];

/** C6: hard ceiling on CSV export rows. */
export const EXPORT_MAX_ROWS = 10_000;

/** C6: a bare `YYYY-MM-DD` upper bound includes that whole day. */
export function inclusiveUpperBound(to: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(to) ? `${to}T23:59:59.999Z` : to;
}

/**
 * Daraja CheckoutRequestIDs look like `ws_CO_04112024103045123456789` — letters,
 * digits and underscores only. Anything else cannot be one of ours, and is
 * rejected before it reaches a query. Deliberately excludes `,` `.` `(` `)` and
 * `:`, the characters PostgREST's filter grammar is built from.
 */
const MPESA_CHECKOUT_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * PostgREST answers a call to a function it cannot find — never migrated, or
 * called with arguments that match no signature — with a 404 and `PGRST202`; a
 * direct Postgres connection raises `42883` instead.
 */
function isMissingFunction(error: { code?: string }): boolean {
  return error.code === 'PGRST202' || error.code === '42883';
}

/** Minimal `orders` row shape needed across the payment flows. */
interface OrderRow {
  id: string;
  order_number: string;
  customer_id: string | null;
  total_kes: number;
  status: string;
  payment_status: string;
  payment_method: string | null;
}

/** `mpesa_transactions` row shape (mirrors migration 0001 + database.types). */
interface MpesaTxRow {
  id: string;
  mpesa_ref: string;
  amount_kes: number;
  customer_phone: string | null;
  order_id: string | null;
  raw: Record<string, unknown> | null;
  status: string;
  received_at: string;
}

/** `pesapal_transactions` row shape. */
interface PesapalTxRow {
  id: string;
  pesapal_order_id: string;
  amount_kes: number | null;
  method: string | null;
  order_id: string | null;
  raw: Record<string, unknown> | null;
  status: string | null;
  received_at: string;
}

/** Customer contact fields resolved alongside an order for notifications. */
interface CustomerContact {
  id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
}

/** Daraja STK callback body (`Body.stkCallback`). */
interface StkCallback {
  MerchantRequestID?: string;
  CheckoutRequestID?: string;
  ResultCode?: number | string;
  ResultDesc?: string;
  CallbackMetadata?: { Item?: { Name: string; Value?: unknown }[] };
}

/**
 * PAYMENTS facade — owns all DB writes for the M-Pesa + Pesapal rails, order
 * resolution, idempotent webhook reconciliation, and best-effort confirmations.
 * The thin `MpesaService` / `PesapalService` clients stay HTTP-only so the Cron
 * module can reuse them; all stateful logic lives here.
 *
 * SECURITY: uses the service-role client (RLS-bypassing). Ownership is enforced
 * IN CODE — customer-initiated flows resolve `customers.id` from the JWT
 * `auth_user_id` and verify the order belongs to that customer. Webhooks are
 * unauthenticated (no JWT) so they rely on the provider tracking ids +
 * idempotency, never on caller identity.
 *
 * MONEY SAFETY: the charged amount is always the order's `total_kes` read from
 * the DB — never a client-supplied figure. An order is credited at most once:
 * webhook/reconcile checks (a) the transaction isn't already in a FINAL status
 * and (b) the order isn't already `paid` before applying.
 */
@Injectable()
export class PaymentsService implements OnModuleInit {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly mpesa: MpesaService,
    private readonly pesapal: PesapalService,
    private readonly email: EmailService,
    private readonly sms: SmsService,
    private readonly auditLog: AuditLogService,
    private readonly config: ConfigService<Env, true>,
    private readonly templates: NotificationTemplatesService,
  ) {}

  private get db() {
    return this.supabase.client;
  }

  onModuleInit(): void {
    if (this.isMockMode()) {
      // Deliberately loud and allowed in any NODE_ENV (owner decision, C3):
      // the demo deployment runs this way until live credentials exist.
      this.logger.warn(
        '*** PAYMENTS_MODE=mock — M-Pesa and Pesapal are SIMULATED. No provider is contacted, ' +
          'no money moves, and orders are marked paid by the simulator. Never run a real shop like this. ***',
      );
    }
  }

  /** True when `PAYMENTS_MODE=mock` (C3). */
  isMockMode(): boolean {
    return this.config.get('PAYMENTS_MODE', { infer: true }) === 'mock';
  }

  /** C2: `GET /payments/config` — which mode the storefront banner reflects. */
  paymentsConfig(): PaymentsConfigView {
    const mode: PaymentsMode = resolvePaymentsMode({
      NODE_ENV: this.config.get('NODE_ENV', { infer: true }),
      PAYMENTS_MODE: this.config.get('PAYMENTS_MODE', { infer: true }),
      MPESA_ENV: this.config.get('MPESA_ENV', { infer: true }),
      PESAPAL_ENV: this.config.get('PESAPAL_ENV', { infer: true }),
    });
    const methods: ('cod' | 'mpesa' | 'pesapal')[] = [];
    // C8: cash on delivery first when offered (COD_ENABLED, default on).
    if (this.config.get('COD_ENABLED', { infer: true })?.trim().toLowerCase() !== 'false') {
      methods.push('cod');
    }
    if (mode === 'mock' || this.mpesa.isConfigured()) methods.push('mpesa');
    if (mode === 'mock' || this.pesapal.isConfigured()) methods.push('pesapal');
    // No promotions at launch: clients hide the promo box unless this is true.
    const promoCodes = promoCodesEnabled(
      this.config.get('PROMO_CODES_ENABLED', { infer: true }) ?? '',
    );
    return { mode, methods, promoCodes };
  }

  /**
   * C9: the storefront/app TEST payment screen settles a mock transaction.
   *
   * 404 unless `PAYMENTS_MODE=mock` — outside mock mode this endpoint does not
   * exist as far as a caller can tell. Only `ws_MOCK_` / `MOCK-` references are
   * accepted, so a real Daraja/Pesapal transaction can never be settled here,
   * and the caller must own the order. Success goes through the SAME
   * `applyMpesaSuccess` / `creditOrder` path as a real confirmation (including
   * C5's refusal to revive an expired order); failure marks the transaction
   * failed. Idempotent: a settled transaction just reports its state.
   */
  async mockComplete(
    authUserId: string,
    reference: string,
    outcome: 'success' | 'failure',
  ): Promise<MockCompleteResult> {
    const notFound = () => new NotFoundException('No test payment with that reference.');
    if (!this.isMockMode()) throw notFound();

    if (isMockMpesaId(reference)) {
      const tx = await this.findMpesaTxByCheckout(reference);
      if (!tx?.order_id) throw notFound();
      const { order } = await this.resolveOwnedOrder(authUserId, tx.order_id);
      if (!FINAL_TX_STATUSES.includes(tx.status)) {
        if (outcome === 'success') {
          await this.applyMpesaSuccess(tx, {
            ResultCode: 0,
            ResultDesc: '[TEST MODE] Simulated success',
            receiptNumber: mockReceipt(),
            source: 'mock_screen',
            providerConfirmed: true,
          });
        } else {
          await this.markMpesaFailed(tx, 1032, '[TEST MODE] Request cancelled by user', {
            source: 'mock_screen',
          });
        }
      }
      const fresh = (await this.findMpesaTxByCheckout(reference)) ?? tx;
      return {
        reference,
        provider: 'mpesa',
        orderId: order.id,
        orderNumber: order.order_number,
        status: fresh.status,
        paid: fresh.status === TX_STATUS.MATCHED,
      };
    }

    if (isMockPesapalId(reference)) {
      const tx = await this.findPesapalTx(reference);
      if (!tx?.order_id) throw notFound();
      const { order } = await this.resolveOwnedOrder(authUserId, tx.order_id);
      let status = tx.status ?? TX_STATUS.PENDING;
      if (!FINAL_TX_STATUSES.includes(status)) {
        if (outcome === 'success') {
          status = (await this.reconcilePesapal(tx, mockPesapalStatus(tx))).status;
        } else {
          const { error } = await this.db
            .from('pesapal_transactions')
            .update({
              status: TX_STATUS.FAILED,
              raw: { ...(tx.raw ?? {}), stage: 'status', source: 'mock_screen', status_code: 2 },
            })
            .eq('id', tx.id)
            .neq('status', TX_STATUS.MATCHED);
          if (error) throw toHttpException(error);
          status = TX_STATUS.FAILED;
        }
      }
      return {
        reference,
        provider: 'pesapal',
        orderId: order.id,
        orderNumber: order.order_number,
        status,
        paid: status === TX_STATUS.MATCHED,
      };
    }

    throw notFound();
  }

  // ── Provider seams: the only places mock mode differs from the real flow ──

  private async pushStk(order: OrderRow, phone: string): Promise<StkPushResponse> {
    if (this.isMockMode()) return mockStkPushResponse();
    return this.mpesa.stkPush({
      amount: order.total_kes,
      phone,
      accountReference: order.order_number,
      transactionDesc: `Order ${order.order_number}`.slice(0, 13),
    });
  }

  /**
   * STK status for a recorded transaction. A mock id is answered by the
   * simulator while mock mode is on and reported as still pending otherwise —
   * it is never sent to Daraja and can never credit an order outside mock mode.
   */
  private async queryStk(tx: MpesaTxRow, checkoutRequestId: string): Promise<StkQueryResponse> {
    if (isMockMpesaId(checkoutRequestId)) {
      if (this.isMockMode()) return mockStkQuery(tx);
      return {
        CheckoutRequestID: checkoutRequestId,
        ResultDesc: 'Simulated payment (mock mode is off)',
      };
    }
    return this.mpesa.stkQuery(checkoutRequestId);
  }

  private async submitPesapal(
    order: OrderRow,
    customer: CustomerContact | null,
  ): Promise<PesapalSubmitResponse> {
    if (this.isMockMode()) {
      const web = this.config.get('WEB_APP_URL', { infer: true }) || 'http://localhost:1112';
      return mockPesapalSubmit(web, order);
    }
    const [firstName, ...rest] = (customer?.full_name ?? '').trim().split(' ');
    return this.pesapal.submitOrder({
      merchantReference: order.order_number,
      amount: order.total_kes,
      description: `Optex order ${order.order_number}`,
      billing: {
        email_address: customer?.email ?? undefined,
        phone_number: customer?.phone ?? undefined,
        first_name: firstName || undefined,
        last_name: rest.join(' ') || undefined,
      },
    });
  }

  private async pesapalStatus(tx: PesapalTxRow): Promise<PesapalTransactionStatus> {
    if (isMockPesapalId(tx.pesapal_order_id)) {
      // C9: a mock card payment is settled only by the test screen's explicit
      // choice (`mockComplete`), so "Cancel" really leaves it unpaid. Until
      // then — and always outside mock mode — it reads as pending.
      return {
        status_code: 0,
        payment_status_description: this.isMockMode()
          ? 'Pending (test payment — use the test payment screen)'
          : 'Simulated payment (mock mode is off)',
      };
    }
    return this.pesapal.getTransactionStatus(tx.pesapal_order_id);
  }

  // ───────────────────────── M-Pesa ──────────────────────────────────────

  /**
   * Initiate an STK push for one of the caller's pending-payment orders.
   *
   * ROW KEYING: `mpesa_transactions` has a single unique key (`mpesa_ref`). No
   * CheckoutRequestID column exists, so until a real M-Pesa receipt arrives we
   * use the CheckoutRequestID AS the `mpesa_ref` placeholder (also stored in
   * `raw.CheckoutRequestID`/`raw.MerchantRequestID`). The callback later swaps
   * `mpesa_ref` to the real MpesaReceiptNumber. Lookups by CheckoutRequestID
   * therefore hit the unique index.
   *
   * CONCURRENCY (SPEC-11 B-7): an order has at most one live attempt at a time.
   * The order is CLAIMED before Daraja is called — the pending row is only
   * written after it answers, so a check-then-insert would let two requests
   * that arrive together both find nothing and both push. A repeat request to
   * the same number is answered with the live prompt's CheckoutRequestID
   * instead of sending another; a different number, or the other rail, is a 409.
   * The claim is released once the attempt is recorded (the `pending` row then
   * carries the guard) or once Daraja has plainly refused — but NOT when the
   * outcome is unknown, since a prompt may be on the handset.
   */
  async initiateMpesaStkPush(
    authUserId: string,
    orderId: string,
    rawPhone: string,
  ): Promise<MpesaStkPushResult> {
    const phone = normalizeKenyanMsisdn(rawPhone);
    if (!phone) {
      throw new BadRequestException(
        'Invalid phone number — expected a Kenyan MSISDN (e.g. 0712345678).',
      );
    }

    const { order, customer } = await this.resolveOwnedOrder(authUserId, orderId);
    this.assertPayable(order);
    await this.assertDestinationAllowed(order, customer, phone);

    const claim = await this.acquireAttempt(order.id);
    if (!claim.claimed) {
      if (claim.reason === 'in_flight') {
        throw new ConflictException(inFlightMessage(claim.retryAfterSeconds));
      }
      const outcome = classifyMpesaAttempt(claim, phone);
      if (outcome.kind === 'conflict') throw new ConflictException(outcome.message);
      this.logger.log(`Answered a repeat STK request for order ${order.id} with its live prompt`);
      return outcome.result;
    }

    let push: StkPushResponse;
    try {
      push = await this.pushStk(order, phone);
    } catch (err) {
      // Anything but "outcome unknown" happened before the push left, or after
      // Daraja said no — nothing is on a handset, so free the order for an
      // immediate retry. An unknown outcome leaves the claim to expire.
      if (!(err instanceof MpesaPushOutcomeUnknownException)) {
        await this.releaseAttempt(order.id);
      }
      throw err;
    }

    // Persist the pending transaction keyed by CheckoutRequestID.
    const { error } = await this.db.from('mpesa_transactions').insert({
      mpesa_ref: push.CheckoutRequestID,
      amount_kes: order.total_kes,
      customer_phone: phone,
      order_id: order.id,
      status: TX_STATUS.PENDING,
      raw: {
        stage: 'stk_push',
        MerchantRequestID: push.MerchantRequestID,
        CheckoutRequestID: push.CheckoutRequestID,
        ResponseCode: push.ResponseCode,
        ResponseDescription: push.ResponseDescription,
        CustomerMessage: push.CustomerMessage,
      },
    });
    if (error) {
      // Unique violation = a row for this CheckoutRequestID already exists
      // (Daraja replayed the same id). Treat as already-initiated, not fatal.
      if (error.code !== '23505') {
        // The prompt is on a handset and we hold no record of it. The claim is
        // deliberately kept: releasing it would invite a retry, and with it a
        // second prompt on top of one we cannot see. It expires by itself.
        this.logger.error(`Failed to persist M-Pesa transaction: ${error.message}`);
        throw new InternalServerErrorException('Could not record the payment attempt.');
      }
    }

    // Recorded, so the `pending` row now carries the guard. Release only AFTER
    // the row is committed — the claim query in migration 0042 depends on it.
    await this.releaseAttempt(order.id);

    return {
      checkoutRequestId: push.CheckoutRequestID,
      merchantRequestId: push.MerchantRequestID ?? null,
      message:
        push.CustomerMessage ??
        'STK push sent. Enter your M-Pesa PIN on your phone to complete payment.',
    };
  }

  /**
   * Query the live status of an STK push (authed) and reconcile if the push has
   * resolved. Order ownership is checked via the stored transaction's order.
   */
  async queryMpesaStatus(authUserId: string, checkoutRequestId: string): Promise<MpesaStatusView> {
    const tx = await this.findMpesaTxByCheckout(checkoutRequestId);
    if (!tx) {
      throw new NotFoundException('No M-Pesa transaction for that request id.');
    }
    // Audit C-04: this used to read `if (tx.order_id)`, so a transaction with
    // no order skipped the ownership check entirely — any authenticated caller
    // knowing a CheckoutRequestID would get its status and trigger a live
    // Daraja query against it. Every insert sets `order_id`, so the null case
    // should not arise; treat it as unresolvable rather than as unowned.
    if (!tx.order_id) {
      throw new NotFoundException('No M-Pesa transaction for that request id.');
    }
    // Confirm the caller owns the order behind this transaction.
    await this.resolveOwnedOrder(authUserId, tx.order_id);

    const result = await this.queryStk(tx, checkoutRequestId);
    const resultCode = result.ResultCode !== undefined ? Number(result.ResultCode) : null;

    // Reconcile from the query result if it resolved and the tx is still open.
    if (resultCode !== null && !FINAL_TX_STATUSES.includes(tx.status)) {
      if (resultCode === 0) {
        await this.applyMpesaSuccess(tx, {
          ResultCode: 0,
          ResultDesc: result.ResultDesc,
          receiptNumber: isMockMpesaId(checkoutRequestId) ? mockReceipt() : undefined,
          source: 'query',
          providerConfirmed: true,
        });
      } else {
        await this.markMpesaFailed(tx, resultCode, result.ResultDesc ?? null, {
          source: 'query',
        });
      }
    }

    const fresh = (await this.findMpesaTxByCheckout(checkoutRequestId)) ?? tx;
    return {
      checkoutRequestId,
      resultCode,
      resultDesc: result.ResultDesc ?? null,
      status: fresh.status,
      orderId: fresh.order_id,
      paid: fresh.status === TX_STATUS.MATCHED,
    };
  }

  /**
   * Handle the Daraja STK callback. IDEMPOTENT + always returns Daraja's
   * required ack regardless of outcome (the controller wraps the ack).
   */
  async handleMpesaCallback(body: unknown): Promise<void> {
    const stk = this.extractStkCallback(body);
    if (!stk?.CheckoutRequestID) {
      this.logger.warn('M-Pesa callback missing stkCallback/CheckoutRequestID');
      return;
    }

    const tx = await this.findMpesaTxByCheckout(stk.CheckoutRequestID);
    if (!tx) {
      // Unknown CheckoutRequestID — log the raw payload for manual recon but
      // still ack so Daraja stops retrying.
      this.logger.warn(`M-Pesa callback for unknown CheckoutRequestID ${stk.CheckoutRequestID}`);
      return;
    }

    // IDEMPOTENCY: ignore if this transaction already reached a final state.
    if (FINAL_TX_STATUSES.includes(tx.status)) {
      this.logger.log(`M-Pesa callback ignored — tx ${tx.id} already ${tx.status}`);
      return;
    }

    // Daraja STK callbacks are unauthenticated and their ResultCode and
    // CallbackMetadata can be forged. Treat this request only as a trigger;
    // the provider's authenticated STK query is the source of truth.
    let query: StkQueryResponse;
    try {
      query = await this.queryStk(tx, stk.CheckoutRequestID);
    } catch (error) {
      this.logger.error(
        `M-Pesa callback re-query failed for ${stk.CheckoutRequestID}: ${(error as Error).message}`,
      );
      await this.db
        .from('mpesa_transactions')
        .update({
          raw: {
            ...(tx.raw ?? {}),
            stage: 'provider_query_error',
            callback: stk,
            query_error: (error as Error).message,
          },
        })
        .eq('id', tx.id);
      return;
    }

    const providerResultCode =
      query.ResultCode !== undefined && query.ResultCode !== null ? Number(query.ResultCode) : null;

    if (providerResultCode === 0) {
      // The query response does not repeat the amount. The amount is therefore
      // the amount bound to this CheckoutRequestID at STK initiation; any
      // callback amount is retained for audit but is never trusted for credit.
      await this.applyMpesaSuccess(tx, {
        ResultCode: 0,
        ResultDesc: query.ResultDesc ?? stk.ResultDesc,
        receiptNumber: this.extractCallbackMetadata(stk.CallbackMetadata).MpesaReceiptNumber,
        phoneNumber: this.extractCallbackMetadata(stk.CallbackMetadata).PhoneNumber,
        amount: this.extractCallbackMetadata(stk.CallbackMetadata).Amount,
        source: 'callback_query',
        providerConfirmed: true,
        raw: { callback: stk, providerQuery: query },
      });
    } else if (providerResultCode !== null) {
      await this.markMpesaFailed(
        tx,
        providerResultCode,
        query.ResultDesc ?? stk.ResultDesc ?? null,
        {
          source: 'callback_query',
          raw: { callback: stk, providerQuery: query },
        },
      );
    } else {
      await this.db
        .from('mpesa_transactions')
        .update({
          raw: {
            ...(tx.raw ?? {}),
            stage: 'provider_query_pending',
            callback: stk,
            providerQuery: query,
          },
        })
        .eq('id', tx.id);
    }
  }

  /** Mark an M-Pesa transaction successful + credit its order (idempotent). */
  private async applyMpesaSuccess(
    tx: MpesaTxRow,
    info: {
      ResultCode: number;
      ResultDesc?: string | null;
      receiptNumber?: string;
      phoneNumber?: string;
      amount?: number;
      source: string;
      providerConfirmed?: boolean;
      raw?: unknown;
    },
  ): Promise<void> {
    if (FINAL_TX_STATUSES.includes(tx.status)) return;

    // PROVIDER + AMOUNT VERIFICATION: the provider query confirms the
    // CheckoutRequestID actually succeeded. When Daraja includes an amount in
    // callback metadata, it must still agree with the amount bound to the STK
    // request; missing callback metadata is allowed only after the provider
    // query has independently confirmed success. A callback alone can never
    // satisfy this check.
    const paidAmount = info.amount === undefined ? null : Number(info.amount);
    const providerUnverified = info.providerConfirmed !== true;
    const amountMismatched =
      paidAmount !== null &&
      Number.isFinite(paidAmount) &&
      Math.abs(paidAmount - Number(tx.amount_kes)) > 0.01;

    if (providerUnverified || amountMismatched) {
      this.logger.error(
        providerUnverified
          ? `M-Pesa success for tx ${tx.id} was not independently provider-confirmed — holding for manual reconcile`
          : `M-Pesa amount mismatch on tx ${tx.id}: expected ${tx.amount_kes}, paid ${paidAmount} — holding for manual reconcile`,
      );
      await this.db
        .from('mpesa_transactions')
        .update({
          raw: {
            ...(tx.raw ?? {}),
            stage: providerUnverified ? 'provider_unverified' : 'amount_mismatch',
            source: info.source,
            expected_amount: tx.amount_kes,
            paid_amount: info.amount ?? null,
            callback: info.raw ?? null,
          },
        })
        .eq('id', tx.id);
      return;
    }

    // Prefer the real M-Pesa receipt as the permanent reference; fall back to
    // the CheckoutRequestID we stored at push time.
    const mpesaRef = info.receiptNumber ?? tx.mpesa_ref;

    const { error } = await this.db
      .from('mpesa_transactions')
      .update({
        mpesa_ref: mpesaRef,
        status: TX_STATUS.MATCHED,
        customer_phone: info.phoneNumber ? String(info.phoneNumber) : tx.customer_phone,
        raw: {
          ...(tx.raw ?? {}),
          stage: 'callback_success',
          source: info.source,
          ResultCode: info.ResultCode,
          ResultDesc: info.ResultDesc ?? null,
          MpesaReceiptNumber: info.receiptNumber ?? null,
          callback: info.raw ?? null,
        },
      })
      .eq('id', tx.id)
      .neq('status', TX_STATUS.MATCHED); // guard against a concurrent apply
    if (error) {
      // A unique-violation on mpesa_ref means the receipt is already recorded
      // (duplicate callback) — safe to treat as done.
      if (error.code === '23505') {
        this.logger.log(`M-Pesa receipt ${mpesaRef} already recorded`);
        return;
      }
      this.logger.error(`Failed to mark M-Pesa tx matched: ${error.message}`);
      return;
    }

    if (tx.order_id) {
      await this.creditOrder(tx.order_id, 'mpesa', mpesaRef);
    }
  }

  /** Mark an M-Pesa transaction failed (idempotent; never credits the order). */
  private async markMpesaFailed(
    tx: MpesaTxRow,
    resultCode: number,
    resultDesc: string | null,
    info: { source: string; raw?: unknown },
  ): Promise<void> {
    if (FINAL_TX_STATUSES.includes(tx.status)) return;
    const { error } = await this.db
      .from('mpesa_transactions')
      .update({
        status: TX_STATUS.FAILED,
        raw: {
          ...(tx.raw ?? {}),
          stage: 'callback_failed',
          source: info.source,
          ResultCode: resultCode,
          ResultDesc: resultDesc,
          callback: info.raw ?? null,
        },
      })
      .eq('id', tx.id)
      .neq('status', TX_STATUS.MATCHED);
    if (error) {
      this.logger.error(`Failed to mark M-Pesa tx failed: ${error.message}`);
    }
  }

  // ───────────────────────── Pesapal ─────────────────────────────────────

  /**
   * Initiate a Pesapal payment for one of the caller's pending orders.
   *
   * CONCURRENCY (SPEC-11 B-7): the same guard as the STK push — one live attempt
   * per order across both rails. A repeat request is answered with the open
   * session's redirect URL rather than a second session (which also overwrote
   * `orders.pesapal_id`).
   *
   * The one difference is when the claim is freed: ALWAYS, on any exit. A
   * session the customer was never handed a URL for cannot be paid, so unlike an
   * STK prompt — which reaches the handset whatever we hear back — a failed or
   * unrecorded submit leaves nothing live to protect against.
   */
  async initiatePesapal(authUserId: string, orderId: string): Promise<PesapalInitiateResult> {
    const { order, customer } = await this.resolveOwnedOrder(authUserId, orderId);
    this.assertPayable(order);

    const claim = await this.acquireAttempt(order.id);
    if (!claim.claimed) {
      if (claim.reason === 'in_flight') {
        throw new ConflictException(inFlightMessage(claim.retryAfterSeconds));
      }
      const outcome = classifyPesapalAttempt(claim);
      if (outcome.kind === 'conflict') throw new ConflictException(outcome.message);
      this.logger.log(`Answered a repeat card request for order ${order.id} with its open session`);
      return outcome.result;
    }

    try {
      const submitted = await this.submitPesapal(order, customer);

      const { error } = await this.db.from('pesapal_transactions').insert({
        pesapal_order_id: submitted.order_tracking_id,
        amount_kes: order.total_kes,
        order_id: order.id,
        status: TX_STATUS.PENDING,
        raw: {
          stage: 'submit',
          merchant_reference: submitted.merchant_reference,
          redirect_url: submitted.redirect_url,
        },
      });
      if (error && error.code !== '23505') {
        this.logger.error(`Failed to persist Pesapal transaction: ${error.message}`);
        throw new InternalServerErrorException('Could not record the payment attempt.');
      }

      // Record the tracking id on the order for cross-reference (best-effort).
      await this.db
        .from('orders')
        .update({ pesapal_id: submitted.order_tracking_id })
        .eq('id', order.id);

      return {
        orderTrackingId: submitted.order_tracking_id,
        redirectUrl: submitted.redirect_url,
        message: 'Redirect the customer to complete payment.',
      };
    } finally {
      // After the row is committed on the success path, so the `pending` row is
      // what guards the order from here on.
      await this.releaseAttempt(order.id);
    }
  }

  /** Query + reconcile a Pesapal transaction (authed; ownership checked). */
  async queryPesapalStatus(
    authUserId: string,
    orderTrackingId: string,
  ): Promise<PesapalStatusView> {
    const tx = await this.findPesapalTx(orderTrackingId);
    if (!tx) {
      throw new NotFoundException('No Pesapal transaction for that tracking id.');
    }
    if (tx.order_id) {
      await this.resolveOwnedOrder(authUserId, tx.order_id);
    }

    const status = await this.reconcilePesapal(tx);
    return status;
  }

  /**
   * Handle the Pesapal IPN. The IPN body is NOT trusted — we read only the
   * OrderTrackingId from it, then call GetTransactionStatus to resolve the real
   * outcome. IDEMPOTENT.
   */
  async handlePesapalIpn(orderTrackingId: string): Promise<void> {
    if (!orderTrackingId) {
      this.logger.warn('Pesapal IPN missing OrderTrackingId');
      return;
    }
    const tx = await this.findPesapalTx(orderTrackingId);
    if (!tx) {
      this.logger.warn(`Pesapal IPN for unknown OrderTrackingId ${orderTrackingId}`);
      return;
    }
    if (FINAL_TX_STATUSES.includes(tx.status ?? '')) {
      this.logger.log(`Pesapal IPN ignored — tx ${tx.id} already ${tx.status}`);
      return;
    }
    await this.reconcilePesapal(tx);
  }

  /**
   * Re-query Pesapal for the authoritative status and apply it idempotently.
   * Returns the resolved status view.
   */
  private async reconcilePesapal(
    tx: PesapalTxRow,
    knownStatus?: PesapalTransactionStatus,
  ): Promise<PesapalStatusView> {
    const remote = knownStatus ?? (await this.pesapalStatus(tx));
    const code = remote.status_code ?? null;
    const desc = remote.payment_status_description ?? null;

    // status_code: 1 COMPLETED, 2 FAILED, 3 REVERSED, 0 INVALID/pending.
    let nextStatus = tx.status ?? TX_STATUS.PENDING;
    const alreadyFinal = FINAL_TX_STATUSES.includes(tx.status ?? '');

    if (!alreadyFinal) {
      if (code === 1) nextStatus = TX_STATUS.MATCHED;
      else if (code === 2) nextStatus = TX_STATUS.FAILED;
      else if (code === 3) nextStatus = TX_STATUS.REVERSED;
      else nextStatus = TX_STATUS.PENDING;

      // AMOUNT VERIFICATION: a "completed" Pesapal payment is only credited when
      // the provider-reported amount matches what we submitted (tx.amount_kes,
      // derived from order.total_kes). On mismatch we keep the tx PENDING and
      // hold for manual reconcile rather than crediting on a wrong figure.
      const amountMismatch =
        nextStatus === TX_STATUS.MATCHED &&
        remote.amount !== undefined &&
        remote.amount !== null &&
        tx.amount_kes !== null &&
        Math.abs(Number(remote.amount) - Number(tx.amount_kes)) > 0.01;
      if (amountMismatch) {
        this.logger.error(
          `Pesapal amount mismatch on tx ${tx.id}: expected ${tx.amount_kes}, reported ${remote.amount} — holding for manual reconcile`,
        );
        nextStatus = TX_STATUS.PENDING;
      }

      const { error } = await this.db
        .from('pesapal_transactions')
        .update({
          status: nextStatus,
          method: remote.payment_method ?? tx.method,
          // Never overwrite the authoritative charge amount; keep the
          // provider-reported figure in `raw` for the audit trail.
          raw: {
            ...(tx.raw ?? {}),
            stage: 'status',
            status_code: code,
            payment_status_description: desc,
            confirmation_code: remote.confirmation_code ?? null,
            provider_reported_amount: remote.amount ?? null,
            amount_mismatch: amountMismatch || undefined,
          },
        })
        .eq('id', tx.id);
      if (error) {
        this.logger.error(`Failed to update Pesapal tx: ${error.message}`);
      }

      if (nextStatus === TX_STATUS.MATCHED && tx.order_id) {
        await this.creditOrder(
          tx.order_id,
          'pesapal',
          remote.confirmation_code ?? tx.pesapal_order_id,
        );
      }
    }

    return {
      orderTrackingId: tx.pesapal_order_id,
      paymentStatusDescription: desc,
      statusCode: code,
      status: nextStatus,
      orderId: tx.order_id,
      paid: nextStatus === TX_STATUS.MATCHED,
    };
  }

  // ───────────────────────── Admin ───────────────────────────────────────

  /**
   * Unified, paginated list of M-Pesa + Pesapal transactions (admin only).
   * Merges both tables in memory across the requested page window — fine at the
   * expected transaction volumes; revisit with a SQL view/union if it grows.
   */
  async adminListPayments(
    query: AdminListPaymentsQueryDto,
  ): Promise<PaginatedPayments<AdminPaymentView>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;

    const collected = await this.collectPayments(query, 500);

    const total = collected.length;
    const start = (page - 1) * pageSize;
    const items = collected.slice(start, start + pageSize);

    return { items, page, pageSize, total };
  }

  /**
   * C6: `GET /admin/payments/export` — the list's filters, as CSV, newest
   * first, capped at {@link EXPORT_MAX_ROWS}. Payer phones are included: the
   * route carries the same `payments.read` permission as the list that already
   * shows them.
   */
  async adminExportPaymentsCsv(query: AdminListPaymentsQueryDto): Promise<string> {
    const rows = (await this.collectPayments(query, EXPORT_MAX_ROWS)).slice(0, EXPORT_MAX_ROWS);
    return csvDocument(
      [
        'id',
        'provider',
        'reference',
        'amount_kes',
        'status',
        'order_id',
        'order_number',
        'customer_phone',
        'method',
        'received_at',
      ],
      rows.map((r) => [
        r.id,
        r.provider,
        r.reference,
        r.amountKes,
        r.status,
        r.orderId,
        r.orderNumber,
        r.customerPhone,
        r.method,
        r.receivedAt,
      ]),
    );
  }

  private async collectPayments(
    query: AdminListPaymentsQueryDto,
    limitPerProvider: number,
  ): Promise<AdminPaymentView[]> {
    const wantMpesa = !query.provider || query.provider === PaymentProviderFilter.MPESA;
    const wantPesapal = !query.provider || query.provider === PaymentProviderFilter.PESAPAL;
    const to = query.to ? inclusiveUpperBound(query.to) : undefined;

    const collected: AdminPaymentView[] = [];

    if (wantMpesa) {
      let q = this.db
        .from('mpesa_transactions')
        .select(
          'id, mpesa_ref, amount_kes, customer_phone, order_id, status, received_at, order:orders!order_id(order_number)',
        );
      if (query.status) q = q.eq('status', query.status);
      if (query.orderId) q = q.eq('order_id', query.orderId);
      if (query.from) q = q.gte('received_at', query.from);
      if (to) q = q.lte('received_at', to);
      const { data, error } = await q
        .order('received_at', { ascending: false })
        .limit(limitPerProvider);
      if (error) throw toHttpException(error);
      for (const r of (data ?? []) as unknown as (MpesaTxRow & {
        order: { order_number: string } | null;
      })[]) {
        collected.push({
          id: r.id,
          provider: 'mpesa',
          reference: r.mpesa_ref,
          amountKes: r.amount_kes,
          status: r.status,
          orderId: r.order_id,
          orderNumber: r.order?.order_number ?? null,
          customerPhone: r.customer_phone,
          method: 'mpesa',
          receivedAt: r.received_at,
        });
      }
    }

    if (wantPesapal) {
      let q = this.db
        .from('pesapal_transactions')
        .select(
          'id, pesapal_order_id, amount_kes, method, order_id, status, received_at, order:orders!order_id(order_number)',
        );
      if (query.status) q = q.eq('status', query.status);
      if (query.orderId) q = q.eq('order_id', query.orderId);
      if (query.from) q = q.gte('received_at', query.from);
      if (to) q = q.lte('received_at', to);
      const { data, error } = await q
        .order('received_at', { ascending: false })
        .limit(limitPerProvider);
      if (error) throw toHttpException(error);
      for (const r of (data ?? []) as unknown as (PesapalTxRow & {
        order: { order_number: string } | null;
      })[]) {
        collected.push({
          id: r.id,
          provider: 'pesapal',
          reference: r.pesapal_order_id,
          amountKes: r.amount_kes,
          status: r.status ?? TX_STATUS.PENDING,
          orderId: r.order_id,
          orderNumber: r.order?.order_number ?? null,
          customerPhone: null,
          method: r.method,
          receivedAt: r.received_at,
        });
      }
    }

    collected.sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime());
    return collected;
  }

  /**
   * Re-query the provider for a transaction by its PK and reconcile both the
   * transaction and (on success) its order. Addresses MISSING_FEATURES A-2/P-6.
   */
  async adminReconcile(
    transactionId: string,
    provider: ReconcileProvider,
    actorUser: AuthUser,
  ): Promise<ReconcileResult> {
    const result = await this.adminReconcileImpl(transactionId, provider);
    await this.auditLog.record({
      actor: actorUser,
      action: 'payments.reconcile',
      resourceType:
        provider === ReconcileProvider.MPESA ? 'mpesa_transactions' : 'pesapal_transactions',
      resourceId: transactionId,
      after: result,
    });
    return result;
  }

  /**
   * The reconcile logic itself, without the audit-log wrapper — called by
   * `adminReconcile()` (a human admin action, audited) AND directly by
   * {@link MpesaPollingJob} (a system/cron action with no human actor to
   * attribute an audit entry to; not `private` for exactly this reason).
   */
  async adminReconcileImpl(
    transactionId: string,
    provider: ReconcileProvider,
  ): Promise<ReconcileResult> {
    if (provider === ReconcileProvider.MPESA) {
      const { data, error } = await this.db
        .from('mpesa_transactions')
        .select('id, mpesa_ref, amount_kes, customer_phone, order_id, raw, status, received_at')
        .eq('id', transactionId)
        .maybeSingle();
      if (error) throw toHttpException(error);
      if (!data) throw new NotFoundException('M-Pesa transaction not found.');
      const tx = data as MpesaTxRow;
      const previousStatus = tx.status;

      // The CheckoutRequestID lives in raw; if absent (already swapped to a
      // receipt) we can't re-query, so report the stored state.
      const checkoutId = (tx.raw?.CheckoutRequestID as string | undefined) ?? null;
      if (!checkoutId) {
        return {
          provider: 'mpesa',
          transactionId: tx.id,
          previousStatus,
          status: tx.status,
          orderId: tx.order_id,
          orderMarkedPaid: tx.status === TX_STATUS.MATCHED,
          changed: false,
          detail: 'No CheckoutRequestID stored to re-query; transaction already resolved.',
        };
      }

      const result = await this.queryStk(tx, checkoutId);
      const resultCode = result.ResultCode !== undefined ? Number(result.ResultCode) : null;

      if (resultCode === null) {
        return {
          provider: 'mpesa',
          transactionId: tx.id,
          previousStatus,
          status: tx.status,
          orderId: tx.order_id,
          orderMarkedPaid: tx.status === TX_STATUS.MATCHED,
          changed: false,
          detail: `Daraja has no final result yet: ${result.ResultDesc ?? 'pending'}`,
        };
      }

      if (resultCode === 0) {
        await this.applyMpesaSuccess(tx, {
          ResultCode: 0,
          ResultDesc: result.ResultDesc,
          receiptNumber: isMockMpesaId(checkoutId) ? mockReceipt() : undefined,
          source: 'reconcile',
          providerConfirmed: true,
        });
      } else if (!FINAL_TX_STATUSES.includes(tx.status)) {
        await this.markMpesaFailed(tx, resultCode, result.ResultDesc ?? null, {
          source: 'reconcile',
        });
      }

      const fresh = (await this.findMpesaTxByCheckout(checkoutId)) ?? tx;
      return {
        provider: 'mpesa',
        transactionId: tx.id,
        previousStatus,
        status: fresh.status,
        orderId: fresh.order_id,
        orderMarkedPaid: fresh.status === TX_STATUS.MATCHED,
        changed: fresh.status !== previousStatus,
        detail: result.ResultDesc ?? `ResultCode ${resultCode}`,
      };
    }

    // Pesapal
    const { data, error } = await this.db
      .from('pesapal_transactions')
      .select('id, pesapal_order_id, amount_kes, method, order_id, raw, status, received_at')
      .eq('id', transactionId)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Pesapal transaction not found.');
    const tx = data as PesapalTxRow;
    const previousStatus = tx.status ?? TX_STATUS.PENDING;

    const view = await this.reconcilePesapal(tx);
    return {
      provider: 'pesapal',
      transactionId: tx.id,
      previousStatus,
      status: view.status,
      orderId: view.orderId,
      orderMarkedPaid: view.paid,
      changed: view.status !== previousStatus,
      detail: view.paymentStatusDescription ?? `status_code ${view.statusCode}`,
    };
  }

  /**
   * Manually link an unmatched provider transaction to an order (by order
   * number) and credit it. For admin resolution of orphan payments the
   * automatic reconcile couldn't tie to an order. Idempotent on the credit.
   */
  async adminLinkPayment(
    transactionId: string,
    provider: ReconcileProvider,
    orderNumber: string,
    actorUser: AuthUser,
  ): Promise<ReconcileResult> {
    const result = await this.adminLinkPaymentImpl(transactionId, provider, orderNumber);
    await this.auditLog.record({
      actor: actorUser,
      action: 'payments.link',
      resourceType:
        provider === ReconcileProvider.MPESA ? 'mpesa_transactions' : 'pesapal_transactions',
      resourceId: transactionId,
      after: result,
      metadata: { orderNumber },
    });
    return result;
  }

  private async adminLinkPaymentImpl(
    transactionId: string,
    provider: ReconcileProvider,
    orderNumber: string,
  ): Promise<ReconcileResult> {
    const { data: orderRow, error: orderErr } = await this.db
      .from('orders')
      .select('id, order_number, total_kes, status, payment_status, payment_method')
      .eq('order_number', orderNumber.trim())
      .maybeSingle();
    if (orderErr) throw toHttpException(orderErr);
    if (!orderRow) {
      throw new NotFoundException(`Order "${orderNumber}" not found.`);
    }
    const order = orderRow as Pick<
      OrderRow,
      'id' | 'order_number' | 'total_kes' | 'status' | 'payment_status' | 'payment_method'
    >;
    const orderId = order.id;

    if (order.payment_status === 'paid') {
      throw new ConflictException(`Order ${order.order_number} has already been paid.`);
    }
    if (order.status !== 'pending_payment') {
      throw new ConflictException(
        `Order ${order.order_number} is not awaiting payment (status: ${order.status}).`,
      );
    }
    if (order.payment_method && order.payment_method !== provider) {
      throw new ConflictException(
        `Order ${order.order_number} expects ${order.payment_method}, not ${provider}.`,
      );
    }

    if (provider === ReconcileProvider.MPESA) {
      const tx = await this.db
        .from('mpesa_transactions')
        .select('id, mpesa_ref, amount_kes, order_id, status')
        .eq('id', transactionId)
        .maybeSingle();
      if (tx.error) throw toHttpException(tx.error);
      if (!tx.data) throw new NotFoundException('M-Pesa transaction not found.');
      const row = tx.data as {
        id: string;
        mpesa_ref: string;
        amount_kes: number | null;
        order_id: string | null;
        status: string;
      };
      const previousStatus = row.status;

      if (FINAL_TX_STATUSES.includes(row.status)) {
        throw new ConflictException(`M-Pesa transaction is already ${row.status}.`);
      }
      if (row.order_id && row.order_id !== orderId) {
        throw new ConflictException('M-Pesa transaction is already linked to another order.');
      }
      if (
        row.amount_kes === null ||
        !Number.isFinite(Number(row.amount_kes)) ||
        Math.abs(Number(row.amount_kes) - Number(order.total_kes)) > 0.01
      ) {
        throw new ConflictException(
          `Payment amount ${row.amount_kes ?? 'unknown'} does not match order total ${order.total_kes}.`,
        );
      }

      const { error: upErr } = await this.db
        .from('mpesa_transactions')
        .update({ order_id: orderId, status: TX_STATUS.MATCHED })
        .eq('id', transactionId);
      if (upErr) throw toHttpException(upErr);

      await this.creditOrder(orderId, 'mpesa', row.mpesa_ref);

      return {
        provider: 'mpesa',
        transactionId,
        previousStatus,
        status: TX_STATUS.MATCHED,
        orderId,
        orderMarkedPaid: true,
        changed: previousStatus !== TX_STATUS.MATCHED,
        detail: `Linked to order ${orderNumber}.`,
      };
    }

    // Pesapal
    const tx = await this.db
      .from('pesapal_transactions')
      .select('id, pesapal_order_id, amount_kes, order_id, status')
      .eq('id', transactionId)
      .maybeSingle();
    if (tx.error) throw toHttpException(tx.error);
    if (!tx.data) throw new NotFoundException('Pesapal transaction not found.');
    const row = tx.data as {
      id: string;
      pesapal_order_id: string;
      amount_kes: number | null;
      order_id: string | null;
      status: string | null;
    };
    const previousStatus = row.status ?? TX_STATUS.PENDING;

    if (FINAL_TX_STATUSES.includes(previousStatus)) {
      throw new ConflictException(`Pesapal transaction is already ${previousStatus}.`);
    }
    if (row.order_id && row.order_id !== orderId) {
      throw new ConflictException('Pesapal transaction is already linked to another order.');
    }
    if (
      row.amount_kes === null ||
      !Number.isFinite(Number(row.amount_kes)) ||
      Math.abs(Number(row.amount_kes) - Number(order.total_kes)) > 0.01
    ) {
      throw new ConflictException(
        `Payment amount ${row.amount_kes ?? 'unknown'} does not match order total ${order.total_kes}.`,
      );
    }

    const { error: upErr } = await this.db
      .from('pesapal_transactions')
      .update({ order_id: orderId, status: TX_STATUS.MATCHED })
      .eq('id', transactionId);
    if (upErr) throw toHttpException(upErr);

    await this.creditOrder(orderId, 'pesapal', row.pesapal_order_id);

    return {
      provider: 'pesapal',
      transactionId,
      previousStatus,
      status: TX_STATUS.MATCHED,
      orderId,
      orderMarkedPaid: true,
      changed: previousStatus !== TX_STATUS.MATCHED,
      detail: `Linked to order ${orderNumber}.`,
    };
  }

  // ───────────────────────── Shared helpers ──────────────────────────────

  /**
   * Reserves the order for one payment attempt, waiting briefly for a request
   * that is still talking to the provider (SPEC-11 B-7, migration 0042).
   *
   * Returns a claim that was WON, or the reason it was refused. A refusal
   * because another request is mid-call is retried for up to `ATTEMPT_WAIT_MS`,
   * which is what makes concurrent duplicates idempotent: the first request
   * records its attempt, the next poll sees it as `live_attempt`, and both
   * callers end up holding the same CheckoutRequestID. If the first request
   * instead fails cleanly it releases the claim, and the poll wins it.
   */
  private async acquireAttempt(orderId: string): Promise<AttemptClaim> {
    const deadline = Date.now() + ATTEMPT_WAIT_MS;
    for (;;) {
      const claim = await this.claimAttemptOnce(orderId);
      if (claim.claimed || claim.reason !== 'in_flight') return claim;

      const remaining = deadline - Date.now();
      if (remaining <= 0) return claim;
      await new Promise<void>((resolve) =>
        setTimeout(resolve, Math.min(ATTEMPT_POLL_MS, remaining)),
      );
    }
  }

  private async claimAttemptOnce(orderId: string): Promise<AttemptClaim> {
    const { data, error } = await this.db.rpc('claim_payment_attempt', {
      p_order_id: orderId,
      p_window_seconds: PAYMENT_ATTEMPT_WINDOW_SECONDS,
    });

    if (error) {
      if (isMissingFunction(error)) {
        // Deploy order: the API can ship before migration 0042 reaches the
        // database. Refusing every payment until it does would trade a rare
        // double-debit for a certain outage, so this one case proceeds
        // unguarded — loudly. Any OTHER failure below fails closed.
        this.logger.error(
          'claim_payment_attempt is missing — migration 0042 has not been applied. ' +
            'Payment attempts are NOT guarded against concurrency until it is.',
        );
        return { claimed: true };
      }
      this.logger.error(`Could not claim a payment attempt for order ${orderId}: ${error.message}`);
      throw new ServiceUnavailableException(
        'We could not start your payment just now. Please try again in a moment.',
      );
    }

    const claim = parseAttemptClaim(data);
    if (!claim) {
      // Never read an unrecognised payload as "claimed".
      this.logger.error(
        `claim_payment_attempt returned an unrecognised payload: ${JSON.stringify(data)?.slice(0, 200)}`,
      );
      throw new ServiceUnavailableException(
        'We could not start your payment just now. Please try again in a moment.',
      );
    }
    return claim;
  }

  /**
   * Frees the order. Best-effort by design: a failed release is not a failed
   * payment, because the claim expires on its own — the worst case is the order
   * being closed to a retry for the remainder of the window.
   */
  private async releaseAttempt(orderId: string): Promise<void> {
    const { error } = await this.db.rpc('release_payment_attempt', { p_order_id: orderId });
    if (error && !isMissingFunction(error)) {
      this.logger.warn(
        `Could not release the payment claim for order ${orderId}: ${error.message}`,
      );
    }
  }

  /**
   * Limits how many DISTINCT phone numbers one order may push to.
   *
   * Audit A-03. `phone` is supplied by the client and validated only for shape:
   * `normalizeKenyanMsisdn` confirms it is a well-formed Kenyan MSISDN, never
   * that it belongs to the caller. Combined with the service's own idempotency
   * note — "a second STK attempt for the same order simply inserts a new
   * pending row" — one unpaid order could drive an unlimited number of PIN
   * prompts at an arbitrary handset.
   *
   * The number is NOT forced to the customer's own: paying from another line
   * (a spouse's, an employer's) is ordinary here, and rejecting it would break
   * real checkouts. What is bounded is the SPREAD — an order may reach a small
   * number of destinations, retried as often as the throttle allows, which
   * covers every honest case and none of the abusive one.
   *
   * A push to a number other than the customer's own is recorded either way,
   * so a pattern of them is visible in the audit log rather than only in
   * Daraja's billing.
   */
  private async assertDestinationAllowed(
    order: OrderRow,
    customer: CustomerContact | null,
    phone: string,
  ): Promise<void> {
    const ownPhone = customer?.phone ? normalizeKenyanMsisdn(customer.phone) : null;

    const { data, error } = await this.db
      .from('mpesa_transactions')
      .select('customer_phone')
      .eq('order_id', order.id);

    if (error) {
      // Don't fail a legitimate payment because the audit read failed; the
      // throttle is still in force.
      this.logger.error(
        `Could not read prior STK destinations for order ${order.id}: ${error.message}`,
      );
      return;
    }

    const used = new Set(
      (data ?? [])
        .map((row) => (row as { customer_phone: string | null }).customer_phone)
        .filter((p): p is string => !!p),
    );

    if (!used.has(phone) && used.size >= MAX_STK_DESTINATIONS_PER_ORDER) {
      throw new BadRequestException(
        `This order has already been sent to ${MAX_STK_DESTINATIONS_PER_ORDER} different phone numbers. ` +
          'Please complete the payment on one of them, or place a new order.',
      );
    }

    if (ownPhone && phone !== ownPhone) {
      // Deliberately a log line, not an `audit_log` row: that table records
      // privileged STAFF mutations and its `record()` takes an `AuthUser`.
      // This is a customer action worth being able to correlate, not a
      // privileged one.
      this.logger.warn(
        `STK push for order ${order.id} targets ${maskPhone(phone)}, not the customer's own number ` +
          `(${used.size + (used.has(phone) ? 0 : 1)}/${MAX_STK_DESTINATIONS_PER_ORDER} destinations used)`,
      );
    }
  }

  /**
   * Resolve an order and verify it belongs to the JWT caller. Returns the order
   * plus the customer contact for notifications. Throws 404 if missing, 403 if
   * it belongs to a different customer.
   */
  private async resolveOwnedOrder(
    authUserId: string,
    orderId: string,
  ): Promise<{ order: OrderRow; customer: CustomerContact | null }> {
    const { data: customer, error: custErr } = await this.db
      .from('customers')
      .select('id, email, full_name, phone')
      .eq('auth_user_id', authUserId)
      .maybeSingle();
    if (custErr) throw toHttpException(custErr);
    if (!customer) {
      throw new NotFoundException('No customer profile for the current user.');
    }

    const { data: order, error: orderErr } = await this.db
      .from('orders')
      .select('id, order_number, customer_id, total_kes, status, payment_status, payment_method')
      .eq('id', orderId)
      .maybeSingle();
    if (orderErr) throw toHttpException(orderErr);
    if (!order) throw new NotFoundException('Order not found.');

    if ((order as OrderRow).customer_id !== (customer as CustomerContact).id) {
      throw new ForbiddenException('This order does not belong to you.');
    }

    return {
      order: order as OrderRow,
      customer: customer as CustomerContact,
    };
  }

  /** Reject orders that are already paid or not in a payable state. */
  private assertPayable(order: OrderRow): void {
    // C5/C7: one stable `code` for "this order can no longer take a payment",
    // so clients can send the customer back to their orders (or a fresh
    // checkout) without parsing the message.
    if (order.payment_status === 'paid') {
      throw new ConflictException({
        code: ORDER_NOT_PAYABLE,
        message: 'This order has already been paid.',
      });
    }
    if (order.status !== 'pending_payment') {
      throw new ConflictException({
        code: ORDER_NOT_PAYABLE,
        message:
          order.status === 'cancelled'
            ? 'This order was cancelled (unpaid orders expire). Please place a new order.'
            : `Order is not awaiting payment (status: ${order.status}).`,
      });
    }
    if (!(order.total_kes > 0)) {
      throw new BadRequestException('Order total must be greater than zero.');
    }
  }

  /**
   * Credit a paid order: set `payment_status='paid'`, stamp the provider
   * reference, and — only when the order was still `pending_payment` — advance
   * `status` to `processing`. IDEMPOTENT: every update is guarded on the
   * payment being unpaid, and the confirmation only fires when this call
   * actually transitioned the row.
   *
   * Review fix (b7debde #1): staff may already have moved an unpaid order on
   * (`received`/`processing`/…) before the provider confirmed. That money is
   * real and the order is live, so it is credited too — without touching its
   * fulfilment status. Only a CANCELLED order is refused (C5): its stock has
   * been returned and may since have been sold, so a payment must never
   * revive it. The transaction stays `matched` and the order shows up in the
   * admin "needs attention" list ({@link adminPaymentsNeedingAttention}).
   * `expire_unpaid_order` (0045) locks the row, so the two cannot interleave.
   *
   * The customer confirmation is fire-and-forget: this runs inside the
   * provider webhooks, which must acknowledge promptly whatever SMS/email do.
   */
  private async creditOrder(
    orderId: string,
    provider: 'mpesa' | 'pesapal',
    reference: string,
  ): Promise<void> {
    const patch: Record<string, unknown> = {
      payment_status: 'paid',
      payment_method: provider,
    };
    if (provider === 'mpesa') patch.mpesa_ref = reference;
    else patch.pesapal_id = reference;
    // The customer-facing proof of payment (migration 0051): the M-Pesa receipt
    // or Pesapal confirmation code (`MOCK…` in mock mode).
    patch.payment_reference = reference;

    const select = 'id, order_number, customer_id, total_kes, status, payment_status';
    // 1) The normal case: awaiting payment → processing.
    let { data, error } = await this.updateOrderTolerant(
      orderId,
      { ...patch, status: 'processing' },
      (q) => q.eq('status', 'pending_payment').in('payment_status', UNPAID_PAYMENT_STATUSES),
      select,
    );
    // 2) Staff already advanced it: credit, keep the fulfilment status.
    if (!error && (!data || data.length === 0)) {
      ({ data, error } = await this.updateOrderTolerant(
        orderId,
        patch,
        (q) =>
          q
            .neq('status', 'pending_payment')
            .neq('status', 'cancelled')
            .in('payment_status', UNPAID_PAYMENT_STATUSES),
        select,
      ));
    }
    if (error) {
      this.logger.error(`Failed to credit order ${orderId} (${provider}): ${error.message}`);
      return;
    }
    if (!data || data.length === 0) {
      const { data: current } = await this.db
        .from('orders')
        .select('status, payment_status')
        .eq('id', orderId)
        .maybeSingle();
      const row = current as { status: string; payment_status: string } | null;
      if (row?.payment_status === 'paid') {
        // Already paid by a prior callback — nothing more to do (no double SMS).
        this.logger.log(`Order ${orderId} already paid; skipping re-credit.`);
      } else {
        // Late payment: recorded on the transaction, surfaced to admins, never applied.
        this.logger.error(
          `LATE PAYMENT: ${provider} ${reference} landed on order ${orderId} in status ` +
            `${row?.status ?? 'unknown'} / payment ${row?.payment_status ?? 'unknown'} — not applied; ` +
            `listed under payments needing attention.`,
        );
      }
      return;
    }

    const order = data[0] as {
      id: string;
      order_number: string;
      customer_id: string | null;
      total_kes: number;
    };
    void this.sendPaymentConfirmation(order, provider, reference);
  }

  /**
   * Review fix (b7debde #4): an `orders` update that survives the API being
   * deployed before migration 0051 (`orders.payment_reference`). PostgREST
   * answers an unknown column with PGRST204 (or Postgres 42703); losing the
   * whole credit over a display-only column would drop a real payment, so the
   * write is retried once without it and the gap logged.
   */
  private async updateOrderTolerant(
    orderId: string,
    patch: Record<string, unknown>,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    guard: (q: any) => any,
    select: string,
  ): Promise<{ data: Record<string, unknown>[] | null; error: { message: string } | null }> {
    const run = (p: Record<string, unknown>) =>
      guard(this.db.from('orders').update(p).eq('id', orderId)).select(select) as Promise<{
        data: Record<string, unknown>[] | null;
        error: { message: string; code?: string } | null;
      }>;
    const first = await run(patch);
    if (first.error && 'payment_reference' in patch && isUnknownColumnError(first.error)) {
      this.logger.warn(
        `orders.payment_reference is missing (migration 0051 not applied?) — ` +
          `crediting order ${orderId} without it.`,
      );
      const rest = { ...patch };
      delete rest.payment_reference;
      return run(rest);
    }
    return first;
  }

  /** Best-effort SMS + email payment confirmation. Never throws. */
  private async sendPaymentConfirmation(
    order: { order_number: string; customer_id: string | null; total_kes: number },
    provider: 'mpesa' | 'pesapal',
    reference: string,
  ): Promise<void> {
    try {
      if (!order.customer_id) return;
      const { data: customer } = await this.db
        .from('customers')
        .select('email, phone')
        .eq('id', order.customer_id)
        .maybeSingle();
      const contact = customer as { email: string | null; phone: string | null } | null;

      // SPEC-12 E: text from the `payment.received` templates.
      const vars = {
        order_number: order.order_number,
        total: Number(order.total_kes).toFixed(2),
        provider: provider === 'mpesa' ? 'M-Pesa' : 'Pesapal',
        reference,
      };

      if (contact?.email) {
        const msg = await this.templates.render('payment.received', 'email', vars);
        await this.email.sendEmail({
          to: contact.email,
          subject: msg.subject ?? '',
          html: msg.body,
          text: msg.text ?? undefined,
        });
      }
      if (contact?.phone) {
        const msg = await this.templates.render('payment.received', 'sms', vars);
        await this.sms.sendSms(contact.phone, msg.body);
      }
    } catch (e) {
      this.logger.warn(
        `Payment confirmation failed for ${order.order_number}: ${(e as Error).message}`,
      );
    }
  }

  // ─── Transaction lookups ───

  private async findMpesaTxByCheckout(checkoutRequestId: string): Promise<MpesaTxRow | null> {
    // The CheckoutRequestID is stored both as `mpesa_ref` (pre-receipt) and in
    // `raw.CheckoutRequestID`. Match either so we find the row before AND after
    // the receipt swap.
    //
    // This used to be a single `.or()` built by interpolating the id straight
    // into PostgREST's filter grammar, where a comma or a dot starts a new
    // clause — so a crafted id could rewrite the filter and select a row that
    // was never its own. DTO validation was not a fix on its own: the hot path
    // here is handleMpesaCallback, whose body arrives as `unknown` from a
    // public unauthenticated webhook and never passes through a DTO.
    //
    // Two guards, because either alone is thin:
    //   1. reject anything outside Daraja's id charset outright, and
    //   2. use `.eq()` for both lookups, whose values the client encodes as
    //      parameters, so there is no filter grammar left to escape.
    if (!MPESA_CHECKOUT_ID_RE.test(checkoutRequestId)) {
      this.logger.warn(
        `Rejected malformed CheckoutRequestID in M-Pesa tx lookup: ${JSON.stringify(checkoutRequestId).slice(0, 120)}`,
      );
      return null;
    }

    const columns = 'id, mpesa_ref, amount_kes, customer_phone, order_id, raw, status, received_at';

    for (const column of ['mpesa_ref', 'raw->>CheckoutRequestID'] as const) {
      const { data, error } = await this.db
        .from('mpesa_transactions')
        .select(columns)
        .eq(column, checkoutRequestId)
        .order('received_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) {
        this.logger.error(`M-Pesa tx lookup failed on ${column}: ${error.message}`);
        return null;
      }
      if (data) return data as MpesaTxRow;
    }
    return null;
  }

  private async findPesapalTx(orderTrackingId: string): Promise<PesapalTxRow | null> {
    const { data, error } = await this.db
      .from('pesapal_transactions')
      .select('id, pesapal_order_id, amount_kes, method, order_id, raw, status, received_at')
      .eq('pesapal_order_id', orderTrackingId)
      .maybeSingle();
    if (error) {
      this.logger.error(`Pesapal tx lookup failed: ${error.message}`);
      return null;
    }
    return (data as PesapalTxRow | null) ?? null;
  }

  // ─── Daraja callback parsing ───

  /** Pull `Body.stkCallback` out of an arbitrary Daraja callback payload. */
  private extractStkCallback(body: unknown): StkCallback | null {
    if (!body || typeof body !== 'object') return null;
    const b = body as Record<string, unknown>;
    const outer = (b.Body ?? b.body) as Record<string, unknown> | undefined;
    const stk = (outer?.stkCallback ?? b.stkCallback) as Record<string, unknown> | undefined;
    if (!stk) return null;
    return stk as StkCallback;
  }

  /** Flatten Daraja's CallbackMetadata.Item[] {Name,Value} list to an object. */
  private extractCallbackMetadata(
    metadata: { Item?: { Name: string; Value?: unknown }[] } | undefined,
  ): {
    MpesaReceiptNumber?: string;
    Amount?: number;
    PhoneNumber?: string;
    TransactionDate?: string;
  } {
    const out: Record<string, unknown> = {};
    for (const item of metadata?.Item ?? []) {
      if (item && item.Name !== undefined) {
        out[item.Name] = item.Value;
      }
    }
    return {
      MpesaReceiptNumber: out.MpesaReceiptNumber as string | undefined,
      Amount: out.Amount as number | undefined,
      PhoneNumber: out.PhoneNumber as string | undefined,
      TransactionDate: out.TransactionDate as string | undefined,
    };
  }
  /**
   * Money that needs a human — SPEC-06 R5 and R7, plus C5's late payments.
   *
   * Three situations the system deliberately does not act on, and so would
   * otherwise sit invisible:
   *
   *   paidAndCancelled  the customer paid and the order was then cancelled.
   *                     Client policy is "no refunds", so nothing is refunded
   *                     automatically and nothing ever calls a provider — but
   *                     somebody has to decide what happens to that money, and
   *                     they can only decide if they can see it (R5).
   *
   *   latePayments      a transaction is `matched` to an order that is still
   *                     unpaid — usually it expired and was cancelled (C5),
   *                     and `creditOrder` refuses to revive it; any other
   *                     status means the credit itself failed. Either way the
   *                     money is recorded against an order that does not
   *                     show it.
   *
   *   reversed          the provider reversed a transaction. The system already
   *                     records the status and then does nothing with it (H5:
   *                     the admin handles reversals manually), which means
   *                     today it is recorded and forgotten (R7).
   *
   * Read-only. An item leaves the list once an admin records a decision with
   * {@link adminResolveAttention} (C6) — nothing here acts on money itself.
   */
  async adminPaymentsNeedingAttention(): Promise<PaymentsNeedingAttentionView> {
    const unwrap = <T>(embed: T | T[] | null): T | null =>
      Array.isArray(embed) ? (embed[0] ?? null) : embed;

    const { data: cancelledPaid, error: ordersError } = await this.db
      .from('orders')
      .select('id, order_number, total_kes, payment_method, updated_at')
      .eq('payment_status', 'paid')
      .eq('status', 'cancelled')
      .order('updated_at', { ascending: false })
      .limit(200);
    if (ordersError) {
      this.logger.error(`Could not load paid+cancelled orders: ${ordersError.message}`);
      throw new InternalServerErrorException('Could not load payments needing attention.');
    }

    const lateColumns = (ref: string) =>
      `id, ${ref}, amount_kes, order_id, received_at, order:orders!order_id!inner(order_number, status, payment_status)`;

    const [mpesa, pesapal, mpesaLate, pesapalLate, resolutions] = await Promise.all([
      this.db
        .from('mpesa_transactions')
        .select(
          'id, mpesa_ref, amount_kes, order_id, received_at, order:orders!order_id(order_number)',
        )
        .eq('status', TX_STATUS.REVERSED)
        .order('received_at', { ascending: false })
        .limit(200),
      this.db
        .from('pesapal_transactions')
        .select(
          'id, pesapal_order_id, amount_kes, order_id, received_at, order:orders!order_id(order_number)',
        )
        .eq('status', TX_STATUS.REVERSED)
        .order('received_at', { ascending: false })
        .limit(200),
      this.db
        .from('mpesa_transactions')
        .select(lateColumns('mpesa_ref'))
        .eq('status', TX_STATUS.MATCHED)
        .in('order.payment_status', UNPAID_PAYMENT_STATUSES)
        .order('received_at', { ascending: false })
        .limit(200),
      this.db
        .from('pesapal_transactions')
        .select(lateColumns('pesapal_order_id'))
        .eq('status', TX_STATUS.MATCHED)
        .in('order.payment_status', UNPAID_PAYMENT_STATUSES)
        .order('received_at', { ascending: false })
        .limit(200),
      this.db
        .from('payment_attention_resolutions')
        .select('order_id, transaction_id')
        .order('resolved_at', { ascending: false })
        .limit(2000),
    ]);

    for (const r of [mpesa, pesapal, mpesaLate, pesapalLate]) {
      if (r.error) {
        this.logger.error(`Could not load payments needing attention: ${r.error.message}`);
        throw new InternalServerErrorException('Could not load payments needing attention.');
      }
    }
    // The resolutions table arrives with migration 0048; before it, nothing
    // can have been resolved, so an error here only means "show everything".
    if (resolutions.error) {
      this.logger.warn(`Could not load attention resolutions: ${resolutions.error.message}`);
    }
    const resolvedOrders = new Set<string>();
    const resolvedTx = new Set<string>();
    for (const r of (resolutions.data ?? []) as {
      order_id: string | null;
      transaction_id: string | null;
    }[]) {
      if (r.transaction_id) resolvedTx.add(r.transaction_id);
      else if (r.order_id) resolvedOrders.add(r.order_id);
    }

    const toTx =
      (provider: 'mpesa' | 'pesapal', refKey: string) => (r: Record<string, unknown>) => ({
        id: r.id as string,
        provider,
        reference: (r[refKey] as string) ?? null,
        amountKes: (r.amount_kes as number) ?? null,
        orderId: (r.order_id as string) ?? null,
        orderNumber: unwrap(r.order as { order_number: string } | null)?.order_number ?? null,
        receivedAt: r.received_at as string,
      });
    const byNewest = (a: { receivedAt: string }, b: { receivedAt: string }) =>
      a.receivedAt < b.receivedAt ? 1 : -1;
    const rows = (res: { data: unknown }) => (res.data ?? []) as Record<string, unknown>[];

    const reversed = [
      ...rows(mpesa).map(toTx('mpesa', 'mpesa_ref')),
      ...rows(pesapal).map(toTx('pesapal', 'pesapal_order_id')),
    ]
      .filter((t) => !resolvedTx.has(t.id))
      .sort(byNewest);

    const withOrderStatus =
      (provider: 'mpesa' | 'pesapal', refKey: string) => (r: Record<string, unknown>) => ({
        ...toTx(provider, refKey)(r),
        orderStatus: unwrap(r.order as { status: string } | null)?.status ?? null,
      });
    const latePayments = [
      ...rows(mpesaLate).map(withOrderStatus('mpesa', 'mpesa_ref')),
      ...rows(pesapalLate).map(withOrderStatus('pesapal', 'pesapal_order_id')),
    ]
      .filter((t) => !resolvedTx.has(t.id))
      .sort(byNewest);

    return {
      paidAndCancelled: (cancelledPaid ?? [])
        .filter((o) => !resolvedOrders.has(o.id as string))
        .map((o) => ({
          orderId: o.id as string,
          orderNumber: o.order_number as string,
          totalKes: o.total_kes as number,
          paymentMethod: (o.payment_method as string) ?? null,
          updatedAt: (o.updated_at as string) ?? null,
        })),
      latePayments,
      reversed,
    };
  }

  /**
   * C6: record a human decision on an attention item, which removes it from
   * {@link adminPaymentsNeedingAttention}.
   *
   *   refunded_manually  the money was returned outside the system (M-Pesa
   *                      reversal, bank transfer…). The order's
   *                      `payment_status` becomes `refunded` so reports stop
   *                      counting it as revenue.
   *   no_action          deliberately kept (client "no refunds" policy, or a
   *                      reversal already settled with the provider).
   *
   * Nothing here moves money. Exactly one resolution per item (unique indexes
   * in 0048), so a double submit answers 409 instead of writing twice.
   */
  async adminResolveAttention(
    dto: ResolveAttentionDto,
    actor: AuthUser,
  ): Promise<ResolveAttentionResult> {
    if (!dto.orderId && !dto.transactionId) {
      throw new BadRequestException('Provide orderId or transactionId.');
    }

    // Review fix (b7debde #12): only items actually on the attention list can
    // be resolved — otherwise this endpoint could flip any order to
    // `refunded`. A transaction must be a late payment or a reversal; an
    // order on its own must be a paid-and-cancelled one.
    const attention = await this.adminPaymentsNeedingAttention();
    const listed = dto.transactionId
      ? [...attention.latePayments, ...attention.reversed].some(
          (t) => t.id === dto.transactionId && (!dto.orderId || t.orderId === dto.orderId),
        )
      : attention.paidAndCancelled.some((o) => o.orderId === dto.orderId);
    if (!listed) {
      throw new NotFoundException({
        code: 'NOT_IN_ATTENTION',
        message:
          'That item is not on the payments-needing-attention list (or was already resolved).',
      });
    }

    let orderId = dto.orderId ?? null;
    let provider: 'mpesa' | 'pesapal' | null = null;

    if (dto.transactionId) {
      const [m, p] = await Promise.all([
        this.db
          .from('mpesa_transactions')
          .select('id, order_id')
          .eq('id', dto.transactionId)
          .maybeSingle(),
        this.db
          .from('pesapal_transactions')
          .select('id, order_id')
          .eq('id', dto.transactionId)
          .maybeSingle(),
      ]);
      if (m.error) throw toHttpException(m.error);
      if (p.error) throw toHttpException(p.error);
      const tx = (m.data ?? p.data) as { id: string; order_id: string | null } | null;
      if (!tx) throw new NotFoundException('Transaction not found.');
      provider = m.data ? 'mpesa' : 'pesapal';
      if (orderId && tx.order_id && tx.order_id !== orderId) {
        throw new BadRequestException('That transaction belongs to a different order.');
      }
      orderId = tx.order_id ?? orderId;
    }

    let before: Record<string, unknown> | null = null;
    if (orderId) {
      const { data, error } = await this.db
        .from('orders')
        .select('id, status, payment_status')
        .eq('id', orderId)
        .maybeSingle();
      if (error) throw toHttpException(error);
      if (!data) throw new NotFoundException('Order not found.');
      before = data as Record<string, unknown>;
    }

    // One transaction (0096): the resolution row and, for `refunded_manually`,
    // the order's `refunded` status are written together, so a failure can no
    // longer hide the item as resolved while the order still counts as paid.
    const { data: inserted, error: insertError } = await this.db.rpc('resolve_payment_attention', {
      p_order_id: orderId,
      p_transaction_id: dto.transactionId ?? null,
      p_provider: provider,
      p_outcome: dto.outcome,
      p_note: dto.note.trim(),
      p_actor_id: actor.id,
    });
    if (insertError) {
      if (insertError.code === '23505') {
        throw new ConflictException({
          code: 'ALREADY_RESOLVED',
          message: 'This item has already been resolved.',
        });
      }
      if (insertError.message?.includes('order_not_found')) {
        throw new NotFoundException('Order not found.');
      }
      throw toHttpException(insertError);
    }

    const row = inserted as {
      id: string;
      order_id: string | null;
      transaction_id: string | null;
      outcome: 'refunded_manually' | 'no_action';
      resolved_at: string;
    };

    await this.auditLog.record({
      actor,
      action: 'payments.attention_resolve',
      resourceType: dto.transactionId
        ? provider === 'mpesa'
          ? 'mpesa_transactions'
          : 'pesapal_transactions'
        : 'orders',
      resourceId: dto.transactionId ?? orderId ?? row.id,
      before,
      after: {
        outcome: dto.outcome,
        ...(dto.outcome === 'refunded_manually' && orderId ? { payment_status: 'refunded' } : {}),
      },
      metadata: { note: dto.note.trim(), resolutionId: row.id },
    });

    return {
      id: row.id,
      orderId: row.order_id,
      transactionId: row.transaction_id,
      outcome: row.outcome,
      resolvedAt: row.resolved_at,
    };
  }
}
