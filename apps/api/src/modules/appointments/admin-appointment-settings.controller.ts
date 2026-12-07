import { Body, Controller, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermission } from '../../auth/decorators';
import type { AuthUser } from '../../auth/auth-user';
import { AppointmentSettingsService } from './appointment-settings.service';
import {
  UpdateAppointmentSettingsDto,
  type AppointmentSettingsView,
} from './dto/appointment-settings.dto';

/**
 * `/api/admin/appointment-settings` — per-branch slot settings (wave 3).
 * Read with `appointments.read`; write with `appointments.settings`
 * (migration 0072: Super Admin, Branch Manager). Branch-scoped callers are
 * confined to their own branch (404 otherwise).
 */
@ApiTags('appointments')
@ApiBearerAuth()
@Controller('admin/appointment-settings')
export class AdminAppointmentSettingsController {
  constructor(private readonly settings: AppointmentSettingsService) {}

  @RequirePermission('appointments.read')
  @Get()
  @ApiOperation({ summary: 'Slot settings for every branch the caller can see' })
  list(@CurrentUser() user: AuthUser): Promise<AppointmentSettingsView[]> {
    return this.settings.list(user);
  }

  @RequirePermission('appointments.read')
  @Get(':branchId')
  @ApiOperation({ summary: "One branch's slot settings" })
  get(
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<AppointmentSettingsView> {
    return this.settings.get(branchId, user);
  }

  @RequirePermission('appointments.settings')
  @Put(':branchId')
  @ApiOperation({
    summary: "Replace a branch's slot settings (slot length, hours, breaks, bookings per slot)",
    description:
      'Existing bookings are kept. A booking that no longer falls on the new grid still ' +
      'counts against the slot it falls inside.',
  })
  @ApiOkResponse({ description: 'The saved settings' })
  update(
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Body() dto: UpdateAppointmentSettingsDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AppointmentSettingsView> {
    return this.settings.update(branchId, dto, user);
  }
}
