import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID } from 'class-validator';
import { IsCalendarDate } from './is-calendar-date';

/** ISO calendar date `YYYY-MM-DD`. */
/**
 * Query params for `GET /appointments/slots`. A branch + a calendar date are
 * required; the service derives free 30-minute slots from the branch `hours`
 * for that weekday minus any already-taken appointments.
 */
export class SlotsQueryDto {
  @ApiProperty({ format: 'uuid', description: 'Branch to query availability for.' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({
    description: 'Calendar date (Africa/Nairobi) as YYYY-MM-DD.',
    example: '2026-06-20',
  })
  @IsString()
  @IsCalendarDate()
  date!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Only slots this optometrist can take (auth user id). Omit for any available.',
  })
  @IsOptional()
  @IsUUID()
  optometristId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Consultation type being booked (0082). A type longer than the branch slot needs every slot it overlaps to be free. Omit = one slot.',
  })
  @IsOptional()
  @IsUUID()
  consultationTypeId?: string;
}
