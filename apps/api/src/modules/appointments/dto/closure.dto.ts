import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUUID, Length, Matches, ValidateIf } from 'class-validator';
import { IsCalendarDate } from './is-calendar-date';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Body for `POST /admin/appointment-closures` (migration 0087). */
export class CreateClosureDto {
  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Branch to close. Omit or null for every branch (Super Admin only).',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string | null;

  @ApiProperty({ example: '2026-12-24', description: 'Nairobi calendar date, YYYY-MM-DD.' })
  @IsString()
  @IsCalendarDate()
  date!: string;

  @ApiPropertyOptional({
    example: '14:00',
    description: 'Start of a partial closure (HH:MM). Omit both times for all day.',
  })
  @ValidateIf((o: CreateClosureDto) => o.startTime != null || o.endTime != null)
  @Matches(HHMM, { message: 'startTime must be 24h HH:MM' })
  startTime?: string | null;

  @ApiPropertyOptional({ example: '17:00', description: 'End of a partial closure (HH:MM).' })
  @ValidateIf((o: CreateClosureDto) => o.startTime != null || o.endTime != null)
  @Matches(HHMM, { message: 'endTime must be 24h HH:MM' })
  endTime?: string | null;

  @ApiProperty({ example: 'Staff training', maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : (value as unknown)))
  @IsString()
  @Length(1, 120)
  reason!: string;
}

/** Query for `GET /admin/appointment-closures`. */
export class ClosureQueryDto {
  @ApiPropertyOptional({ description: 'From date (inclusive). Default: today (Nairobi).' })
  @IsOptional()
  @IsString()
  @IsCalendarDate()
  from?: string;

  @ApiPropertyOptional({ description: 'To date (inclusive).' })
  @IsOptional()
  @IsString()
  @IsCalendarDate()
  to?: string;
}

/** A closure as listed in the admin panel. */
export class ClosureDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  branchId!: string | null;

  @ApiProperty({ nullable: true, type: String, description: 'Branch name; null = all branches.' })
  branchName!: string | null;

  @ApiProperty({ example: '2026-12-25' })
  date!: string;

  @ApiProperty({ nullable: true, type: String })
  startTime!: string | null;

  @ApiProperty({ nullable: true, type: String })
  endTime!: string | null;

  @ApiProperty()
  reason!: string;

  @ApiProperty()
  createdAt!: string;
}
