import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../auth/auth-user';
import { CurrentUser, Public, RequirePermission } from '../../auth/decorators';
import { ClinicService } from './clinic.service';
import { ClinicSettingsService } from './clinic-settings.service';
import {
  CreateConsultationTypeDto,
  CreateLeaveDto,
  LeaveQueryDto,
  OptometristsQueryDto,
  ReplaceScheduleDto,
  UpdateConsultationTypeDto,
} from './dto/clinic-settings.dto';

/**
 * R5 clinic follow-ups, staff side, under `/api/clinic`: today's queue, a
 * patient's uploaded scans (signed URL, audited), issued-prescription PDFs.
 * Branch-scoped from the JWT; out-of-branch ids answer 404.
 */
@ApiTags('clinic')
@ApiBearerAuth()
@Controller('clinic')
export class ClinicFollowupsController {
  constructor(private readonly clinic: ClinicService) {}

  @RequirePermission('consultations.read')
  @Get('queue')
  @ApiOperation({ summary: "Today's clinic queue with each patient's queue state" })
  queue(@CurrentUser() user: AuthUser) {
    return this.clinic.queue(user);
  }

  @RequirePermission('consultations.read')
  @Get('patients/:customerId/prescriptions/:prescriptionId/scan')
  @ApiOperation({
    summary: "60 s signed URL for a patient's uploaded prescription scan (audited)",
  })
  scan(
    @Param('customerId', new ParseUUIDPipe()) customerId: string,
    @Param('prescriptionId', new ParseUUIDPipe()) prescriptionId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.clinic.patientScanUrl(customerId, prescriptionId, user);
  }

  @RequirePermission('consultations.read')
  @Get('prescriptions/:id/pdf')
  @ApiOperation({ summary: 'Signed URL (60 s) of an issued prescription PDF (audited)' })
  pdf(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return this.clinic.staffPrescriptionPdf(id, user);
  }
}

/** Reception check-in from the admin appointments list (`appointments.write`). */
@ApiTags('appointments')
@ApiBearerAuth()
@Controller('admin/appointments')
export class AppointmentCheckInController {
  constructor(private readonly clinic: ClinicService) {}

  @RequirePermission('appointments.write')
  @Post(':id/check-in')
  @HttpCode(200)
  @ApiOperation({ summary: 'Check a patient in for their appointment (clinic queue)' })
  checkIn(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return this.clinic.checkIn(id, user);
  }
}

/** Public booking options: consultation types and a branch's optometrists. */
@ApiTags('appointments')
@Controller('appointments')
export class BookingOptionsController {
  constructor(private readonly settings: ClinicSettingsService) {}

  @Public()
  @Get('consultation-types')
  @ApiOperation({ summary: 'Active consultation types for booking' })
  types() {
    return this.settings.listTypes(false);
  }

  @Public()
  @Get('optometrists')
  @ApiOperation({ summary: "A branch's optometrists, for the optional optometrist choice" })
  optometrists(@Query() query: OptometristsQueryDto) {
    return this.settings.publicOptometrists(query.branchId);
  }
}

/** Clinic configuration (`clinic.manage`): consultation types, working patterns, leave. */
@ApiTags('clinic')
@ApiBearerAuth()
@Controller('clinic/settings')
export class ClinicSettingsController {
  constructor(private readonly settings: ClinicSettingsService) {}

  @RequirePermission('clinic.manage')
  @Get('consultation-types')
  @ApiOperation({ summary: 'All consultation types, including inactive' })
  types() {
    return this.settings.listTypes(true);
  }

  @RequirePermission('clinic.manage')
  @Post('consultation-types')
  @ApiOperation({ summary: 'Create a consultation type' })
  createType(@Body() dto: CreateConsultationTypeDto, @CurrentUser() user: AuthUser) {
    return this.settings.createType(dto, user);
  }

  @RequirePermission('clinic.manage')
  @Patch('consultation-types/:id')
  @ApiOperation({ summary: 'Update a consultation type (saving confirms owner-to-confirm rows)' })
  updateType(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateConsultationTypeDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.settings.updateType(id, dto, user);
  }

  @RequirePermission('clinic.manage')
  @Get('optometrists')
  @ApiOperation({ summary: 'Optometrists with their weekly working patterns' })
  optometrists(@CurrentUser() user: AuthUser) {
    return this.settings.optometrists(user);
  }

  @RequirePermission('clinic.manage')
  @Put('optometrists/:optometristId/schedule')
  @ApiOperation({ summary: "Replace an optometrist's weekly pattern at one branch" })
  replaceSchedule(
    @Param('optometristId', new ParseUUIDPipe()) optometristId: string,
    @Body() dto: ReplaceScheduleDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.settings.replaceSchedule(optometristId, dto, user);
  }

  @RequirePermission('clinic.manage')
  @Get('leave')
  @ApiOperation({ summary: 'Upcoming optometrist leave' })
  leave(@Query() query: LeaveQueryDto, @CurrentUser() user: AuthUser) {
    return this.settings.listLeave(query, user);
  }

  @RequirePermission('clinic.manage')
  @Post('leave')
  @ApiOperation({ summary: 'Add leave / off dates for an optometrist' })
  addLeave(@Body() dto: CreateLeaveDto, @CurrentUser() user: AuthUser) {
    return this.settings.addLeave(dto, user);
  }

  @RequirePermission('clinic.manage')
  @Delete('leave/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a leave entry' })
  async deleteLeave(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    await this.settings.deleteLeave(id, user);
  }
}
