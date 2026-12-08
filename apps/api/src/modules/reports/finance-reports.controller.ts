import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../auth/auth-user';
import { CurrentUser, RequirePermission } from '../../auth/decorators';
import { BranchCostsService } from './branch-costs.service';
import { BranchPnlService } from './branch-pnl.service';
import { ClinicUtilisationService } from './clinic-utilisation.service';
import {
  BranchCostQueryDto,
  BranchPnlQueryDto,
  ClinicUtilisationQueryDto,
  CreateBranchCostDto,
  UpdateBranchCostDto,
  type BranchCost,
  type BranchPnlResponse,
  type ClinicUtilisationResponse,
} from './dto/branch-pnl.dto';

/**
 * SPEC-12 C, mounted under `/api/admin/reports`:
 *   * branch costs CRUD and the branch P&L — permission `finance.costs`
 *     (migration 0100: super_admin, accountant; both unscoped roles);
 *   * clinic utilisation — `reports.read`, pinned to the caller's own branch
 *     for branch-scoped staff.
 */
@ApiTags('admin-reports')
@ApiBearerAuth()
@Controller('admin/reports')
export class FinanceReportsController {
  constructor(
    private readonly costs: BranchCostsService,
    private readonly pnl: BranchPnlService,
    private readonly utilisation: ClinicUtilisationService,
  ) {}

  // ── branch costs ───────────────────────────────────────────────────────────

  @RequirePermission('finance.costs')
  @Get('branch-costs')
  @ApiOperation({ summary: 'List branch capex/opex entries' })
  listCosts(@Query() query: BranchCostQueryDto): Promise<BranchCost[]> {
    return this.costs.list(query);
  }

  @RequirePermission('finance.costs')
  @Post('branch-costs')
  @ApiOperation({ summary: 'Record a branch cost' })
  createCost(@Body() dto: CreateBranchCostDto, @CurrentUser() user: AuthUser): Promise<BranchCost> {
    return this.costs.create(user, dto);
  }

  @RequirePermission('finance.costs')
  @Patch('branch-costs/:id')
  @ApiOperation({ summary: 'Edit a branch cost' })
  updateCost(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBranchCostDto,
    @CurrentUser() user: AuthUser,
  ): Promise<BranchCost> {
    return this.costs.update(user, id, dto);
  }

  @RequirePermission('finance.costs')
  @Delete('branch-costs/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a branch cost' })
  async deleteCost(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    await this.costs.remove(user, id);
  }

  // ── P&L ────────────────────────────────────────────────────────────────────

  @RequirePermission('finance.costs')
  @Get('branches/pnl')
  @ApiOperation({
    summary:
      'Branch P&L: net revenue, COGS, gross margin, opex, operating profit, capex, ROI, break-even',
  })
  @ApiOkResponse({ description: 'One row per branch (plus Unattributed)' })
  branchPnl(@Query() query: BranchPnlQueryDto): Promise<BranchPnlResponse> {
    return this.pnl.pnl(query);
  }

  @RequirePermission('finance.costs')
  @Get('branches/pnl/export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="optex-branch-pnl.csv"')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Branch P&L as CSV' })
  branchPnlExport(@Query() query: BranchPnlQueryDto): Promise<string> {
    return this.pnl.pnlCsv(query);
  }

  // ── clinic utilisation ─────────────────────────────────────────────────────

  @RequirePermission('reports.read')
  @Get('clinic-utilisation')
  @ApiOperation({
    summary: 'Clinic utilisation per branch and optometrist: available vs booked slots, no-shows',
  })
  clinicUtilisation(
    @Query() query: ClinicUtilisationQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ClinicUtilisationResponse> {
    return this.utilisation.report(query, user);
  }

  @RequirePermission('reports.read')
  @Get('clinic-utilisation/export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="optex-clinic-utilisation.csv"')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Clinic utilisation as CSV' })
  clinicUtilisationExport(
    @Query() query: ClinicUtilisationQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<string> {
    return this.utilisation.reportCsv(query, user);
  }
}
