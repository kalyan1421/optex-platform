import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsObject, IsOptional, Max, Min } from 'class-validator';
import { MAX_CAPACITY, SLOT_MINUTE_OPTIONS } from '../slot-schedule';

/**
 * Body for `PUT /admin/appointment-settings/:branchId` (wave 3, admin-ops).
 * Shape-checked here; the cross-field rules (breaks inside hours, no overlap,
 * at least one slot per open day) are `validateSlotSettings` in the service,
 * answered as 400 `{ code: 'INVALID_SLOT_SETTINGS', message: [...problems] }`.
 */
export class UpdateAppointmentSettingsDto {
  @ApiProperty({ enum: SLOT_MINUTE_OPTIONS, example: 30 })
  @Type(() => Number)
  @IsInt()
  @IsIn(SLOT_MINUTE_OPTIONS as unknown as number[])
  slotMinutes!: number;

  @ApiProperty({ description: 'Max bookings per slot', minimum: 1, maximum: MAX_CAPACITY })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_CAPACITY)
  capacity!: number;

  @ApiProperty({
    description: 'Opening hours by weekday: {"mon": ["09:00","18:00"], "sun": null, ...}',
    example: { mon: ['09:00', '18:00'], sun: null },
  })
  @IsObject()
  hours!: Record<string, [string, string] | null>;

  @ApiPropertyOptional({
    description: 'Breaks by weekday, each an array of windows: {"mon": [["13:00","14:00"]]}',
    example: { mon: [['13:00', '14:00']] },
  })
  @IsOptional()
  @IsObject()
  breaks?: Record<string, [string, string][] | null>;
}

/** One branch's appointment slot settings, as the admin page edits them. */
export interface AppointmentSettingsView {
  branchId: string;
  branchName: string;
  isActive: boolean;
  slotMinutes: number;
  capacity: number;
  hours: Record<string, [string, string] | null>;
  breaks: Record<string, [string, string][]>;
}
