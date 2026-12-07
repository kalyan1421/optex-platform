import { Module } from '@nestjs/common';
import { CronLeaseService } from '../cron/cron-lease.service';
import { AdminOpsController } from './admin-ops.controller';
import { CancellationAnalyticsService } from './cancellation-analytics.service';
import { Customer360Service } from './customer-360.service';
import { LowStockAlertJob } from './low-stock-alert.job';
import { LowStockService } from './low-stock.service';

/**
 * Wave 3 admin-ops: low-stock alerts (+ daily email job), Customer 360 and
 * cancellation-reason analytics. Pagination of the existing admin lists and
 * the appointment slot settings live in their own modules.
 *
 * `CronLeaseService` is stateless over Supabase, so providing it here rather
 * than importing `CronModule` (which exports nothing) is safe.
 */
@Module({
  controllers: [AdminOpsController],
  providers: [
    LowStockService,
    LowStockAlertJob,
    CronLeaseService,
    Customer360Service,
    CancellationAnalyticsService,
  ],
})
export class AdminOpsModule {}
