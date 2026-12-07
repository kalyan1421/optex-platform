import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser, RequirePermission } from '../../auth/decorators';
import type { Paginated } from '../../common/pagination';
import type { AuthUser } from '../../auth/auth-user';
import { AppointmentsService } from './appointments.service';
import { AdminAppointmentQueryDto } from './dto/admin-appointment-query.dto';
import { UpdateAppointmentDto } from './dto/update-appointment.dto';
import { AdminAppointmentDto, AppointmentDto } from './dto/appointment.dto';

/**
 * Super-admin appointment management. Mounted at `/api/admin/appointments`
 * (global prefix applied in `main.ts`). Every route requires an
 * `appointments.*` permission, enforced by the global `PermissionsGuard`.
 * `list` is branch-scoped server-side for Branch Manager/Staff (R1 1b) — see
 * `appointments.service.ts`'s `listForAdmin`.
 */
@ApiTags('appointments')
@ApiBearerAuth()
@Controller('admin/appointments')
export class AdminAppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @RequirePermission('appointments.read')
  @Get()
  @ApiOperation({ summary: 'List appointments (optional branch/status/date filters)' })
  @ApiOkResponse({
    description: 'Paginated appointments ({ data, page, pageSize, total, totalPages })',
  })
  list(
    @Query() query: AdminAppointmentQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Paginated<AdminAppointmentDto>> {
    return this.appointments.listForAdmin(query, user);
  }

  @RequirePermission('appointments.write')
  @Patch(':id')
  @ApiOperation({
    summary: 'Update an appointment (confirm / cancel / set status / reschedule)',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: AppointmentDto, description: 'The updated appointment' })
  @ApiNotFoundResponse({ description: 'Appointment not found' })
  @ApiConflictResponse({ description: 'New slot already booked' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAppointmentDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AppointmentDto> {
    return this.appointments.updateForAdmin(id, dto, user);
  }
}
