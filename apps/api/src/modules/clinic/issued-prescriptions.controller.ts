import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../auth/auth-user';
import { CurrentUser } from '../../auth/decorators';
import { ClinicService } from './clinic.service';

/**
 * Customer-facing e-prescriptions (CR-01 R5): the prescriptions an Optex
 * optometrist issued to the caller. Mounted at `/api/prescriptions/issued`,
 * beside the upload pipeline's `/api/prescriptions` routes; scoped to the
 * caller's own `customers` row, signed prescriptions only. Another
 * customer's id answers 404.
 */
@ApiTags('prescriptions')
@ApiBearerAuth()
@Controller('prescriptions/issued')
export class IssuedPrescriptionsController {
  constructor(private readonly clinic: ClinicService) {}

  @Get()
  @ApiOperation({ summary: 'My issued e-prescriptions, newest first' })
  list(@CurrentUser() user: AuthUser) {
    return this.clinic.listIssuedForCustomer(user);
  }

  @Get(':id/pdf')
  @ApiOperation({ summary: 'Signed URL (60 s) of the PDF of one of my issued e-prescriptions' })
  pdf(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return this.clinic.customerPrescriptionPdf(user, id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One of my issued e-prescriptions' })
  get(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return this.clinic.getIssuedForCustomer(user, id);
  }
}
