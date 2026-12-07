import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SupabaseService } from '../../supabase/supabase.service';
import { CronLeaseService } from './cron-lease.service';

/**
 * CRON · THROTTLER SWEEP (P-02 follow-up).
 *
 * `throttler_buckets` (0040) gains a row for every distinct IP and user that
 * ever calls the API; `throttler_hit` ignores expired rows but nothing deleted
 * them. Hourly, `throttler_sweep()` removes buckets that expired over an hour
 * ago. Leader-elected; never throws.
 */
@Injectable()
export class ThrottlerSweepJob {
  private readonly logger = new Logger(ThrottlerSweepJob.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly lease: CronLeaseService,
  ) {}

  @Cron('0 7 * * * *', { name: 'throttler-sweep' })
  async sweep(): Promise<void> {
    try {
      if (!(await this.lease.claim('throttler-sweep', 55 * 60))) return;
      const { data, error } = await this.supabase.client.rpc('throttler_sweep');
      if (error) {
        this.logger.warn(`throttler_sweep failed: ${error.message}`);
        return;
      }
      const deleted = Number(data ?? 0);
      if (deleted > 0) this.logger.log(`Throttler sweep removed ${deleted} expired bucket(s).`);
    } catch (err) {
      this.logger.error(`Throttler sweep threw: ${(err as Error).message}`);
    }
  }
}
