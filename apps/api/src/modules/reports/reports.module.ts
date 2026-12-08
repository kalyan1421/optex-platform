import { Module } from '@nestjs/common';
import { BranchCostsService } from './branch-costs.service';
import { BranchPnlService } from './branch-pnl.service';
import { ClinicUtilisationService } from './clinic-utilisation.service';
import { FinanceReportsController } from './finance-reports.controller';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

/**
 * REPORTS module — CR-01 R3 (product analysis) and R4 (branch revenue
 * ranking). The SQL aggregation lives in migration 0062.
 *
 * SPEC-12 C adds branch costs, the branch P&L (0100–0101) and clinic
 * utilisation (`FinanceReportsController`).
 */
@Module({
  controllers: [ReportsController, FinanceReportsController],
  providers: [ReportsService, BranchCostsService, BranchPnlService, ClinicUtilisationService],
})
export class ReportsModule {}
