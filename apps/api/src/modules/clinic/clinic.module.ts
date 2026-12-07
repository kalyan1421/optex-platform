import { Module } from '@nestjs/common';
import { ClinicController } from './clinic.controller';
import { ClinicService } from './clinic.service';
import { ClinicSettingsService } from './clinic-settings.service';
import {
  AppointmentCheckInController,
  BookingOptionsController,
  ClinicFollowupsController,
  ClinicSettingsController,
} from './clinic-followups.controller';
import { IssuedPrescriptionsController } from './issued-prescriptions.controller';

/**
 * CLINIC module — CR-01 R5, the optometrist (doctor) consultation module.
 * Staff routes `/api/clinic/*` (permission-gated, branch-scoped) and the
 * customer's `/api/prescriptions/issued/*`. Tables: `consultations` (0065) and
 * the issued rows of `prescriptions` (0066).
 *
 * Follow-ups (0082–0084): clinic queue + check-in, staff access to uploaded
 * scans, prescription PDFs, consultation types, optometrist working patterns
 * and leave (`/clinic/settings/*`), and public booking options.
 */
@Module({
  controllers: [
    IssuedPrescriptionsController,
    ClinicSettingsController,
    ClinicFollowupsController,
    ClinicController,
    AppointmentCheckInController,
    BookingOptionsController,
  ],
  providers: [ClinicService, ClinicSettingsService],
  exports: [ClinicService],
})
export class ClinicModule {}
