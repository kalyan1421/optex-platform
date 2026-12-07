import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CronLeaseService } from '../cron/cron-lease.service';
import { LowStockService } from './low-stock.service';

/**
 * CRON · DAILY LOW-STOCK ALERT (wave 3, admin-ops).
 *
 * 07:00 Africa/Nairobi every day. Off unless app_settings
 * `inventory.low_stock_daily_alert` is true (toggled on the admin Low stock
 * page). Leader-elected like every job (F-05): the lease outlives the run, so
 * only one replica sends, and the per-recipient dedupe key on each email makes
 * a retry on the same day a no-op. Never throws.
 */
@Injectable()
export class LowStockAlertJob {
  private readonly logger = new Logger(LowStockAlertJob.name);

  constructor(
    private readonly lowStock: LowStockService,
    private readonly lease: CronLeaseService,
  ) {}

  @Cron('0 0 7 * * *', { name: 'low-stock-alert', timeZone: 'Africa/Nairobi' })
  async run(): Promise<void> {
    try {
      if (!(await this.lease.claim('low-stock-alert', 60 * 60))) return;
      const sent = await this.lowStock.sendDailyAlert();
      if (sent > 0) this.logger.log(`Sent ${sent} low-stock alert email(s).`);
    } catch (err) {
      this.logger.error(`Low-stock alert job threw: ${(err as Error).message}`);
    }
  }
}
