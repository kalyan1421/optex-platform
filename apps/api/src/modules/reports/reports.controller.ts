import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../auth/auth-user';
import { CurrentUser, RequirePermission } from '../../auth/decorators';
import { BranchReportQueryDto, ProductReportQueryDto } from './dto/report-query.dto';
import type { BranchReportResponse, ProductReportResponse } from './dto/report-response.dto';
import { ReportsService } from './reports.service';

/**
 * CR-01 R3 + R4 reports, mounted at `/api/admin/reports`. Read-only, gated by
 * `reports.read` (migration 0062: super_admin, accountant, inventory_manager,
 * branch_manager — the last pinned to their own branch by the service).
 * The `/export` routes return the same report as CSV (all rows, no paging).
 */
@ApiTags('admin-reports')
@ApiBearerAuth()
@Controller('admin/reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @RequirePermission('reports.read')
  @Get('products')
  @ApiOperation({
    summary:
      'Product analysis: units, revenue, returns, ASP, stock, sell-through, days of cover, movers',
  })
  @ApiOkResponse({ description: 'Paginated, sortable product (or brand/category) report' })
  products(
    @Query() query: ProductReportQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ProductReportResponse> {
    return this.reports.products(query, user);
  }

  @RequirePermission('reports.read')
  @Get('products/export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="optex-product-report.csv"')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Product analysis as CSV (same filters, all rows)' })
  @ApiOkResponse({ description: 'text/csv' })
  productsExport(
    @Query() query: ProductReportQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<string> {
    return this.reports.productsCsv(query, user);
  }

  @RequirePermission('reports.read')
  @Get('branches')
  @ApiOperation({ summary: 'Branch revenue ranking with change vs the previous equal period' })
  @ApiOkResponse({ description: 'Per-branch revenue, orders, AOV, COD/online split, conversion' })
  branches(
    @Query() query: BranchReportQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<BranchReportResponse> {
    return this.reports.branches(query, user);
  }

  @RequirePermission('reports.read')
  @Get('branches/export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="optex-branch-report.csv"')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Branch revenue ranking as CSV' })
  @ApiOkResponse({ description: 'text/csv' })
  branchesExport(
    @Query() query: BranchReportQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<string> {
    return this.reports.branchesCsv(query, user);
  }
}
