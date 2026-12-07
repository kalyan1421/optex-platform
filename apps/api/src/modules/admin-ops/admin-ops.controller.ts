import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, RequirePermission } from '../../auth/decorators';
import type { AuthUser } from '../../auth/auth-user';
import type { Paginated } from '../../common/pagination';
import { CANCELLATION_REASONS } from '../orders/cancellation-reasons';
import { CancellationAnalyticsService } from './cancellation-analytics.service';
import { Customer360Service } from './customer-360.service';
import { AddCustomerNoteDto, CancellationReasonsQueryDto } from './dto/admin-ops.dto';
import {
  LowStockQueryDto,
  LowStockSettingsDto,
  SetReorderPointDto,
  type LowStockItemView,
  type LowStockSettingsView,
} from './dto/low-stock.dto';
import { LowStockService } from './low-stock.service';

/**
 * Wave 3 admin-ops endpoints that don't belong to one existing module:
 * low-stock alerts, Customer 360 and cancellation-reason analytics. Each
 * route carries its own permission (global `PermissionsGuard`).
 */
@ApiTags('admin-ops')
@ApiBearerAuth()
@Controller()
export class AdminOpsController {
  constructor(
    private readonly lowStock: LowStockService,
    private readonly customer360: Customer360Service,
    private readonly cancellations: CancellationAnalyticsService,
  ) {}

  // ─── Low stock ─────────────────────────────────────────────────────────────

  @RequirePermission('inventory.read')
  @Get('admin/inventory/low-stock')
  @ApiOperation({ summary: 'Stock rows at or below their reorder point (paginated)' })
  listLowStock(
    @Query() query: LowStockQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Paginated<LowStockItemView>> {
    return this.lowStock.list(query, user);
  }

  @RequirePermission('inventory.read')
  @Get('admin/inventory/low-stock/count')
  @ApiOperation({ summary: 'How many stock rows are low — for the sidebar/dashboard badge' })
  lowStockCount(@CurrentUser() user: AuthUser): Promise<{ count: number }> {
    return this.lowStock.count(user);
  }

  @RequirePermission('inventory.read')
  @Get('admin/inventory/low-stock/settings')
  lowStockSettings(): Promise<LowStockSettingsView> {
    return this.lowStock.getSettings();
  }

  @RequirePermission('inventory.reorder')
  @Put('admin/inventory/low-stock/settings')
  @ApiOperation({ summary: 'Global default reorder point and the daily alert switch' })
  updateLowStockSettings(
    @Body() dto: LowStockSettingsDto,
    @CurrentUser() user: AuthUser,
  ): Promise<LowStockSettingsView> {
    if (dto.defaultReorderPoint === undefined && dto.dailyAlert === undefined) {
      throw new BadRequestException({ code: 'NOTHING_TO_UPDATE', message: 'Nothing to update.' });
    }
    return this.lowStock.updateSettings(dto, user);
  }

  @RequirePermission('inventory.reorder')
  @Put('admin/inventory/reorder-point')
  @ApiOperation({
    summary:
      'Set (or clear with null) a reorder point — per branch with branchId, else the product default',
  })
  @ApiOkResponse({ description: "The product's stock rows with their effective reorder points" })
  setReorderPoint(
    @Body() dto: SetReorderPointDto,
    @CurrentUser() user: AuthUser,
  ): Promise<LowStockItemView[]> {
    return this.lowStock.setReorderPoint(dto, user);
  }

  // ─── Customer 360 ─────────────────────────────────────────────────────────

  @RequirePermission('customers.read')
  @Get('admin/customers/:id/overview')
  @ApiOperation({
    summary:
      'Customer 360: profile, orders, payments, appointments, prescriptions, eye records, reviews, wishlist, notes',
    description:
      'Sections the caller lacks the permission for are null and listed in `hiddenSections` ' +
      '(payments and lifetime spend need `payments.read`).',
  })
  customerOverview(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return this.customer360.get(id, user);
  }

  @RequirePermission('customers.notes')
  @Post('admin/customers/:id/notes')
  @ApiOperation({ summary: 'Add an internal staff note to a customer' })
  addCustomerNote(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AddCustomerNoteDto,
    @CurrentUser() user: AuthUser,
  ) {
    if (!dto.body.trim()) {
      throw new BadRequestException({ code: 'EMPTY_NOTE', message: 'A note cannot be empty.' });
    }
    return this.customer360.addNote(id, dto.body, user);
  }

  // ─── Cancellation reasons (SPEC-06 R8) ─────────────────────────────────────

  @Public()
  @Get('cancellation-reasons')
  @ApiOperation({ summary: 'The fixed list of cancellation reason codes and labels' })
  cancellationReasons() {
    return CANCELLATION_REASONS;
  }

  @RequirePermission('analytics.read')
  @Get('admin/analytics/cancellation-reasons')
  @ApiOperation({ summary: 'Cancellation reasons by period (SPEC-06 R8)' })
  cancellationReasonsReport(
    @Query() query: CancellationReasonsQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.cancellations.report(query, user);
  }
}
