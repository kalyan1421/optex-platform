import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../auth/auth-user';
import { CurrentUser, RequirePermission } from '../../auth/decorators';
import { ClinicService } from './clinic.service';
import {
  AmendConsultationDto,
  ClinicScheduleQueryDto,
  IssuePrescriptionDto,
  SaveConsultationDto,
  StartConsultationDto,
} from './dto/clinic.dto';

/**
 * The optometrist's clinic (CR-01 R5). Mounted at `/api/clinic`. Gated by
 * `consultations.read` / `consultations.write` / `prescriptions.issue`
 * (migration 0065: the `doctor` role and Super Admin). Branch-scoped from the
 * caller's JWT `branch_id`; an out-of-branch id answers 404.
 */
@ApiTags('clinic')
@ApiBearerAuth()
@Controller('clinic')
export class ClinicController {
  constructor(private readonly clinic: ClinicService) {}

  @RequirePermission('consultations.read')
  @Get('appointments')
  @ApiOperation({ summary: 'The clinic schedule: today, upcoming (14 days) or one date' })
  schedule(@Query() query: ClinicScheduleQueryDto, @CurrentUser() user: AuthUser) {
    return this.clinic.schedule(user, query);
  }

  @RequirePermission('consultations.write')
  @Post('consultations')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Start the consultation for an appointment (returns the existing one if already started)',
  })
  start(@Body() dto: StartConsultationDto, @CurrentUser() user: AuthUser) {
    return this.clinic.start(dto.appointmentId, user);
  }

  @RequirePermission('consultations.read')
  @Get('consultations/:id')
  @ApiOperation({
    summary: 'A consultation with its versions, patient, intake and issued prescription',
  })
  @ApiOkResponse({ description: 'Consultation detail' })
  get(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return this.clinic.get(id, user);
  }

  @RequirePermission('consultations.write')
  @Patch('consultations/:id')
  @ApiOperation({
    summary: 'Save a draft consultation (409 CONSULTATION_FINALISED once finalised)',
  })
  save(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SaveConsultationDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.clinic.save(id, dto, user);
  }

  @RequirePermission('consultations.write')
  @Post('consultations/:id/finalise')
  @HttpCode(200)
  @ApiOperation({ summary: 'Finalise (sign off) a draft; it becomes immutable' })
  finalise(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return this.clinic.finalise(id, user);
  }

  @RequirePermission('consultations.write')
  @Post('consultations/:id/amend')
  @ApiOperation({
    summary: 'Open an amendment of a finalised consultation as a new draft version',
  })
  amend(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AmendConsultationDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.clinic.amend(id, dto, user);
  }

  @RequirePermission('prescriptions.issue')
  @Post('consultations/:id/prescription')
  @ApiOperation({ summary: 'Issue (sign) the e-prescription for a finalised consultation' })
  issue(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: IssuePrescriptionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.clinic.issuePrescription(id, dto, user);
  }

  @RequirePermission('consultations.read')
  @Get('patients/:customerId/history')
  @ApiOperation({
    summary: "A patient's consultations, prescriptions and intake records (audited)",
  })
  history(
    @Param('customerId', new ParseUUIDPipe()) customerId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.clinic.patientHistory(customerId, user);
  }
}
