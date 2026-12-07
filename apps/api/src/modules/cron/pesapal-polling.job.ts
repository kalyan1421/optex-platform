import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import type { Env } from '../../config/env';
import { SupabaseService } from '../../supabase/supabase.service';
import { ReconcileProvider } from '../payments/dto/reconcile-payment.dto';
import { PesapalService } from '../payments/pesapal.service';
import { PaymentsService } from '../payments/payments.service';
import { TX_STATUS } from '../payments/payments.constants';
import { CronLeaseService } from './cron-lease.service';
import { pollingWindowMs } from './mpesa-polling.job';

/** Leave a fresh session alone — the customer is probably still on Pesapal's page. */
const MIN_AGE_MS = 2 * 60_000;

/**
 * CRON · PESAPAL STATUS POLLING — the Pesapal twin of {@link MpesaPollingJob}.
 *
 * Pesapal's IPN is the only thing that resolved a card payment server-side, and
 * an IPN can be lost exactly like a Daraja callback (cold start on the free
 * Render tier, a deploy, a 5xx). Without this a customer who paid by card could
 * sit in `pending_payment` until the order expired — and C5 now cancels it.
 *
 * Every 3 minutes: pending `pesapal_transactions` between 2 minutes old and the
 * order TTL (+10 min) are re-queried via `PaymentsService.adminReconcileImpl`,
 * which reads GetTransactionStatus and credits idempotently.
 * Leader-elected; never throws; aborts the run if Pesapal becomes unavailable.
 */
@Injectable()
export class PesapalPollingJob {
  private readonly logger = new Logger(PesapalPollingJob.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly payments: PaymentsService,
    private readonly pesapal: PesapalService,
    private readonly lease: CronLeaseService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Cron('15 */3 * * * *', { name: 'pesapal-status-polling' })
  async poll(): Promise<void> {
    try {
      if (!this.pesapal.isConfigured() && !this.payments.isMockMode()) return;
      if (!(await this.lease.claim('pesapal-status-polling', 170))) return;

      const now = Date.now();
      const ttl = Number(this.config.get('ORDER_PAYMENT_TTL_MINUTES', { infer: true }) ?? 60);
      const { data, error } = await this.supabase.client
        .from('pesapal_transactions')
        .select('id')
        .eq('status', TX_STATUS.PENDING)
        .lte('received_at', new Date(now - MIN_AGE_MS).toISOString())
        .gte('received_at', new Date(now - pollingWindowMs(ttl)).toISOString())
        .order('received_at', { ascending: true })
        .limit(50);
      if (error) {
        this.logger.error(`Failed to load pending Pesapal txns: ${error.message}`);
        return;
      }

      let changed = 0;
      for (const tx of (data ?? []) as { id: string }[]) {
        try {
          const result = await this.payments.adminReconcileImpl(tx.id, ReconcileProvider.PESAPAL);
          if (result.changed) changed += 1;
        } catch (err) {
          if (err instanceof ServiceUnavailableException) {
            this.logger.debug(`Pesapal unavailable — aborting this run: ${err.message}`);
            return;
          }
          this.logger.warn(`Failed to reconcile Pesapal tx ${tx.id}: ${(err as Error).message}`);
        }
      }
      if (changed > 0) this.logger.log(`Pesapal polling: ${changed} transaction(s) resolved.`);
    } catch (err) {
      this.logger.error(`Pesapal polling threw: ${(err as Error).message}`);
    }
  }
}
