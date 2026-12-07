import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import type { AuthUser } from '../../auth/auth-user';
import { CurrentUser, RequirePermission } from '../../auth/decorators';
import type { Paginated } from '../../common/pagination';
import {
  CancelPurchaseOrderDto,
  CreatePurchaseOrderDto,
  ListPurchaseOrdersQueryDto,
  UpdatePurchaseOrderDto,
  type PurchaseOrderView,
} from './dto/purchase-order.dto';
import {
  ListRefundsQueryDto,
  RecordRefundDto,
  type OrderRefundView,
  type RecordRefundResult,
} from './dto/refund.dto';
import { PurchaseOrdersService } from './purchase-orders.service';
import { RefundsService } from './refunds.service';
import { ReportDigestService, type DigestSettingsView } from './report-digest.service';

export class DigestSettingsDto {
  @ApiProperty()
  @IsBoolean()
  weeklyDigestEnabled!: boolean;
}

/**
 * Wave 4 ops & finance: manual refund records, purchase orders and the weekly
 * report digest setting. Every write is audit-logged by its service.
 */
@ApiTags('admin-ops-finance')
@ApiBearerAuth()
@Controller()
export class OpsController {
  constructor(
    private readonly refunds: RefundsService,
    private readonly purchaseOrders: PurchaseOrdersService,
    private readonly digest: ReportDigestService,
  ) {}

  // ── Refunds (Optex policy: no automatic refunds; this records them) ─────────

  @RequirePermission('payments.refund')
  @Post('admin/orders/:id/refunds')
  @ApiOperation({ summary: 'Record a manual refund (M-Pesa, bank or cash) against an order' })
  @ApiOkResponse({ description: 'The refund and the order’s new refunded total / payment status' })
  recordRefund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordRefundDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<RecordRefundResult> {
    return this.refunds.record(id, dto, actor);
  }

  @RequirePermission('payments.read')
  @Get('admin/payments/refunds')
  @ApiOperation({ summary: 'Refunds ledger (filters + paging)' })
  listRefunds(@Query() query: ListRefundsQueryDto): Promise<Paginated<OrderRefundView>> {
    return this.refunds.list(query);
  }

  @RequirePermission('payments.read')
  @Get('admin/payments/refunds/export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="optex-refunds.csv"')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Refunds as CSV (same filters, max 10k rows)' })
  exportRefunds(@Query() query: ListRefundsQueryDto): Promise<string> {
    return this.refunds.exportCsv(query);
  }

  // ── Purchase orders (reuse `inventory.receive`) ─────────────────────────────

  @RequirePermission('inventory.receive')
  @Get('admin/purchase-orders')
  @ApiOperation({ summary: 'List purchase orders' })
  listPurchaseOrders(@Query() query: ListPurchaseOrdersQueryDto): Promise<PurchaseOrderView[]> {
    return this.purchaseOrders.list(query);
  }

  @RequirePermission('inventory.receive')
  @Get('admin/purchase-orders/:id')
  getPurchaseOrder(@Param('id', ParseUUIDPipe) id: string): Promise<PurchaseOrderView> {
    return this.purchaseOrders.get(id);
  }

  @RequirePermission('inventory.receive')
  @Post('admin/purchase-orders')
  @ApiOperation({ summary: 'Create a draft purchase order' })
  createPurchaseOrder(
    @Body() dto: CreatePurchaseOrderDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<PurchaseOrderView> {
    return this.purchaseOrders.create(dto, actor);
  }

  @RequirePermission('inventory.receive')
  @Patch('admin/purchase-orders/:id')
  @ApiOperation({ summary: 'Edit a draft purchase order (header and/or lines)' })
  updatePurchaseOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePurchaseOrderDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<PurchaseOrderView> {
    return this.purchaseOrders.update(id, dto, actor);
  }

  @RequirePermission('inventory.receive')
  @Post('admin/purchase-orders/:id/send')
  @ApiOperation({ summary: 'Mark a draft purchase order as sent to the supplier' })
  sendPurchaseOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<PurchaseOrderView> {
    return this.purchaseOrders.send(id, actor);
  }

  @RequirePermission('inventory.receive')
  @Post('admin/purchase-orders/:id/cancel')
  @ApiOperation({ summary: 'Cancel a purchase order (draft, sent or partially received)' })
  cancelPurchaseOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelPurchaseOrderDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<PurchaseOrderView> {
    return this.purchaseOrders.cancel(id, dto.reason, actor);
  }

  // ── Weekly digest setting ───────────────────────────────────────────────────

  @RequirePermission('reports.read')
  @Get('admin/reports/digest-settings')
  @ApiOperation({ summary: 'Weekly report digest setting' })
  getDigestSettings(): Promise<DigestSettingsView> {
    return this.digest.getSettings();
  }

  @RequirePermission('settings.write')
  @Put('admin/reports/digest-settings')
  @ApiOperation({ summary: 'Turn the weekly report digest on or off' })
  updateDigestSettings(
    @Body() dto: DigestSettingsDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<DigestSettingsView> {
    return this.digest.updateSettings(dto.weeklyDigestEnabled, actor);
  }
}
