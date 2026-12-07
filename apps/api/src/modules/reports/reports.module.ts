import { Module } from '@nestjs/common';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

/**
 * REPORTS module — CR-01 R3 (product analysis) and R4 (branch revenue
 * ranking). The SQL aggregation lives in migration 0062.
 */
@Module({
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
