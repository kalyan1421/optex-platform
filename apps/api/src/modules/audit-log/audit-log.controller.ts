import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../../auth/decorators';
import { AuditLogService } from './audit-log.service';
import { AdminAuditLogQueryDto } from './dto/admin-audit-log-query.dto';
import type { PaginatedAuditLog } from './dto/audit-log-entry.dto';

/**
 * Read-only audit log viewer. Mounted at `/api/admin/audit-log`. Gated by
 * `audit_log.read`, held only by Super Admin in the R1 matrix.
 */
@ApiTags('audit-log')
@ApiBearerAuth()
@RequirePermission('audit_log.read')
@Controller('admin/audit-log')
export class AuditLogController {
  constructor(private readonly auditLog: AuditLogService) {}

  @Get()
  @ApiOperation({ summary: 'List audit entries, newest first, with optional filters' })
  @ApiOkResponse({ description: 'Paginated audit entries' })
  list(@Query() query: AdminAuditLogQueryDto): Promise<PaginatedAuditLog> {
    return this.auditLog.listForAdmin(query);
  }

  /** SPEC-12 B: the same filters as CSV (max 10k rows). */
  @Get('export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="optex-audit-log.csv"')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Export audit entries as CSV (same filters as the list)' })
  @ApiOkResponse({ description: 'text/csv' })
  export(@Query() query: AdminAuditLogQueryDto): Promise<string> {
    return this.auditLog.exportForAdminCsv(query);
  }
}
