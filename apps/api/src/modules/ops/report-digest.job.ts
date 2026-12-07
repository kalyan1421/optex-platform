import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CronLeaseService } from '../cron/cron-lease.service';
import { ReportDigestService } from './report-digest.service';

/**
 * CRON · WEEKLY REPORT DIGEST (wave 4). Monday 07:00 Africa/Nairobi. Off
 * unless app_settings `reports.weekly_digest_enabled` is true. Leader-elected
 * like every job (F-05) and deduped per recipient per week. Never throws.
 */
@Injectable()
export class ReportDigestJob {
  private readonly logger = new Logger(ReportDigestJob.name);

  constructor(
    private readonly digest: ReportDigestService,
    private readonly lease: CronLeaseService,
  ) {}

  @Cron('0 0 7 * * 1', { name: 'weekly-report-digest', timeZone: 'Africa/Nairobi' })
  async run(): Promise<void> {
    try {
      if (!(await this.lease.claim('weekly-report-digest', 60 * 60))) return;
      const sent = await this.digest.sendWeeklyDigest();
      if (sent > 0) this.logger.log(`Sent ${sent} weekly report digest email(s).`);
    } catch (err) {
      this.logger.error(`Weekly report digest job threw: ${(err as Error).message}`);
    }
  }
}
