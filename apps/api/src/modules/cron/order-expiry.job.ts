import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import type { Env } from '../../config/env';
import { SupabaseService } from '../../supabase/supabase.service';
import { CustomerNotificationsService } from '../customer-notifications/customer-notifications.service';
import { ReconcileProvider } from '../payments/dto/reconcile-payment.dto';
import { PESAPAL_ATTEMPT_GRACE_MINUTES, TX_STATUS } from '../payments/payments.constants';
import { PaymentsService } from '../payments/payments.service';
import { CronLeaseService } from './cron-lease.service';

/** Orders handled per run; the next run picks up the rest. */
const BATCH = 100;

/**
 * CRON · UNPAID-ORDER EXPIRY (launch-readiness C5).
 *
 * Every 5 minutes: `pending_payment` orders older than
 * `ORDER_PAYMENT_TTL_MINUTES` (default 60) are cancelled and their stock
 * returned through `expire_unpaid_order` (migration 0045), which re-checks
 * everything under a row lock — so a payment landing mid-sweep wins cleanly.
 * The customer gets an in-app/push notification (reason `payment_expired`).
 *
 * BEFORE expiring, each order's still-pending transactions are re-queried
 * once (the same reconcile the admin button and the polling crons use). A
 * customer who paid but whose callback was lost is credited, not cancelled.
 *
 * Cash-on-delivery orders are placed as `received` and are never candidates.
 * Leader-elected like every job here (F-05). Never throws.
 */
@Injectable()
export class OrderExpiryJob {
  private readonly logger = new Logger(OrderExpiryJob.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly payments: PaymentsService,
    private readonly notifications: CustomerNotificationsService,
    private readonly lease: CronLeaseService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  private get db() {
    return this.supabase.client;
  }

  @Cron('30 */5 * * * *', { name: 'order-expiry' })
  async sweep(): Promise<void> {
    try {
      if (!(await this.lease.claim('order-expiry', 4 * 60 + 30))) return;
      const expired = await this.expireDue();
      if (expired > 0) this.logger.log(`Expired ${expired} unpaid order(s).`);
    } catch (err) {
      this.logger.error(`Order expiry sweep threw: ${(err as Error).message}`);
    }
  }

  /** One sweep. Returns how many orders were expired. Public for tests. */
  async expireDue(now: number = Date.now()): Promise<number> {
    const ttl = Number(this.config.get('ORDER_PAYMENT_TTL_MINUTES', { infer: true }) ?? 60);
    const cutoff = new Date(now - ttl * 60_000).toISOString();

    const { data, error } = await this.db
      .from('orders')
      .select('id, order_number, customer_id')
      .eq('status', 'pending_payment')
      // `neq` alone drops NULL payment_method rows (NULL <> 'cod' is NULL), so
      // they would hold stock forever. COD is still never expired.
      .or('payment_method.is.null,payment_method.neq.cod')
      .lt('created_at', cutoff)
      .order('created_at', { ascending: true })
      .limit(BATCH);
    if (error) {
      this.logger.error(`Could not load expiring orders: ${error.message}`);
      return 0;
    }

    let expired = 0;
    for (const order of (data ?? []) as {
      id: string;
      order_number: string;
      customer_id: string | null;
    }[]) {
      try {
        await this.reconcilePending(order.id);

        let { data: done, error: rpcError } = await this.db.rpc('expire_unpaid_order', {
          p_order_id: order.id,
          p_ttl_minutes: ttl,
          p_pesapal_grace_minutes: PESAPAL_ATTEMPT_GRACE_MINUTES,
        });
        if (rpcError?.code === 'PGRST202') {
          // Migration 0057 not applied yet: the two-argument form (2-minute grace).
          this.logger.warn('expire_unpaid_order has no Pesapal grace argument (apply 0057).');
          ({ data: done, error: rpcError } = await this.db.rpc('expire_unpaid_order', {
            p_order_id: order.id,
            p_ttl_minutes: ttl,
          }));
        }
        if (rpcError) {
          this.logger.error(`Could not expire order ${order.id}: ${rpcError.message}`);
          continue;
        }
        if (done !== true) continue;

        expired += 1;
        if (order.customer_id) {
          void this.notifications.notify(
            order.customer_id,
            'order',
            `Order ${order.order_number} cancelled`,
            `We didn't receive payment for order ${order.order_number} within ${ttl} minutes, ` +
              'so it has been cancelled and the items released. You can place it again any time.',
            `/orders/${order.id}/tracking`,
          );
        }
      } catch (err) {
        this.logger.warn(`Expiry of order ${order.id} failed: ${(err as Error).message}`);
      }
    }
    return expired;
  }

  /** Best-effort: settle any pending attempt before deciding the order is unpaid. */
  private async reconcilePending(orderId: string): Promise<void> {
    const [mpesa, pesapal] = await Promise.all([
      this.db
        .from('mpesa_transactions')
        .select('id')
        .eq('order_id', orderId)
        .eq('status', TX_STATUS.PENDING),
      this.db
        .from('pesapal_transactions')
        .select('id')
        .eq('order_id', orderId)
        .eq('status', TX_STATUS.PENDING),
    ]);
    const jobs: [string, ReconcileProvider][] = [
      ...((mpesa.data ?? []) as { id: string }[]).map(
        (r) => [r.id, ReconcileProvider.MPESA] as [string, ReconcileProvider],
      ),
      ...((pesapal.data ?? []) as { id: string }[]).map(
        (r) => [r.id, ReconcileProvider.PESAPAL] as [string, ReconcileProvider],
      ),
    ];
    for (const [id, provider] of jobs) {
      try {
        await this.payments.adminReconcileImpl(id, provider);
      } catch (err) {
        this.logger.debug(
          `Pre-expiry reconcile of ${provider} ${id} failed: ${(err as Error).message}`,
        );
      }
    }
  }
}
