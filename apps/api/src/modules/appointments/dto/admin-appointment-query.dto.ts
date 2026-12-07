import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import { AdminListQueryDto } from '../../../common/pagination';
import { APPOINTMENT_STATUSES, type AppointmentStatus } from './appointment.dto';
import { IsCalendarDate } from './is-calendar-date';

/** ISO calendar date `YYYY-MM-DD`. */
/**
 * Optional filters for `GET /admin/appointments`. Any combination may be
 * supplied; omitting all returns every appointment (newest first).
 */
export const APPOINTMENT_SORTS = ['scheduled_at', 'created_at', 'status'] as const;
export type AppointmentSort = (typeof APPOINTMENT_SORTS)[number];

export class AdminAppointmentQueryDto extends AdminListQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Filter by branch.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: APPOINTMENT_STATUSES, description: 'Filter by status.' })
  @IsOptional()
  @IsIn(APPOINTMENT_STATUSES)
  status?: AppointmentStatus;

  @ApiPropertyOptional({
    description: 'Filter to a single calendar date (Africa/Nairobi), YYYY-MM-DD.',
    example: '2026-06-20',
  })
  @IsOptional()
  @IsString()
  @IsCalendarDate()
  date?: string;

  @ApiPropertyOptional({
    description: 'Scheduled on/after this calendar date (Africa/Nairobi), YYYY-MM-DD.',
  })
  @IsOptional()
  @IsString()
  @IsCalendarDate()
  from?: string;

  @ApiPropertyOptional({
    description: 'Scheduled on/before this calendar date (Africa/Nairobi), YYYY-MM-DD, inclusive.',
  })
  @IsOptional()
  @IsString()
  @IsCalendarDate()
  to?: string;

  @ApiPropertyOptional({ enum: APPOINTMENT_SORTS, default: 'scheduled_at' })
  @IsOptional()
  @IsIn(APPOINTMENT_SORTS)
  sort?: AppointmentSort;
}
