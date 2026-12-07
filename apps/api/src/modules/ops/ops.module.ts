import { Module } from '@nestjs/common';
import { CronLeaseService } from '../cron/cron-lease.service';
import { OpsController } from './ops.controller';
import { PurchaseOrdersService } from './purchase-orders.service';
import { RefundsService } from './refunds.service';
import { ReportDigestJob } from './report-digest.job';
import { ReportDigestService } from './report-digest.service';

/**
 * Wave 4 ops & finance: manual refunds (0090–0091), purchase orders (0093)
 * and the weekly report digest (0094). Margin analysis lives in the reports
 * module (0092); error monitoring in `src/observability`.
 *
 * `CronLeaseService` is stateless over Supabase, so it is provided here the
 * way AdminOpsModule does. `RefundsService` is exported for the admin order
 * detail.
 */
@Module({
  controllers: [OpsController],
  providers: [
    RefundsService,
    PurchaseOrdersService,
    ReportDigestService,
    ReportDigestJob,
    CronLeaseService,
  ],
  exports: [RefundsService],
})
export class OpsModule {}
