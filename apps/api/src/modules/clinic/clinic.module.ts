import { Module } from '@nestjs/common';
import { ClinicController } from './clinic.controller';
import { ClinicService } from './clinic.service';
import { IssuedPrescriptionsController } from './issued-prescriptions.controller';

/**
 * CLINIC module — CR-01 R5, the optometrist (doctor) consultation module.
 * Staff routes `/api/clinic/*` (permission-gated, branch-scoped) and the
 * customer's `/api/prescriptions/issued/*`. Tables: `consultations` (0065) and
 * the issued rows of `prescriptions` (0066).
 */
@Module({
  controllers: [IssuedPrescriptionsController, ClinicController],
  providers: [ClinicService],
  exports: [ClinicService],
})
export class ClinicModule {}
