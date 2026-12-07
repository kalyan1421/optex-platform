import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { WEEKDAYS } from '../../appointments/slot-schedule';
import { IsCalendarDate } from '../../appointments/dto/is-calendar-date';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class CreateConsultationTypeDto {
  @ApiProperty({ example: 'Eye examination' })
  @IsString()
  @Length(1, 80)
  name!: string;

  @ApiProperty({ example: 30, minimum: 5, maximum: 240 })
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(240)
  durationMinutes!: number;

  @ApiPropertyOptional({ example: 0, description: 'Fee in KES (default 0).' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  feeKes?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10_000)
  sortOrder?: number;
}

export class UpdateConsultationTypeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 80)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(240)
  durationMinutes?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  feeKes?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10_000)
  sortOrder?: number;
}

export class ScheduleWindowDto {
  @ApiProperty({ enum: WEEKDAYS })
  @IsIn(WEEKDAYS as unknown as string[])
  weekday!: string;

  @ApiProperty({ example: '09:00' })
  @Matches(HHMM, { message: 'start must be 24h HH:MM' })
  start!: string;

  @ApiProperty({ example: '13:00' })
  @Matches(HHMM, { message: 'end must be 24h HH:MM' })
  end!: string;
}

/** Body for `PUT /clinic/settings/optometrists/:optometristId/schedule`. Replaces the pattern at one branch. */
export class ReplaceScheduleDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ type: [ScheduleWindowDto] })
  @IsArray()
  @ArrayMaxSize(28)
  @ValidateNested({ each: true })
  @Type(() => ScheduleWindowDto)
  windows!: ScheduleWindowDto[];
}

export class CreateLeaveDto {
  @ApiProperty({ format: 'uuid', description: 'Optometrist (auth user id).' })
  @IsUUID()
  optometristId!: string;

  @ApiProperty({ example: '2026-12-24' })
  @IsString()
  @IsCalendarDate()
  startDate!: string;

  @ApiProperty({ example: '2026-12-26' })
  @IsString()
  @IsCalendarDate()
  endDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class LeaveQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  optometristId?: string;

  @ApiPropertyOptional({ description: 'Leave ending on/after this date (default: today).' })
  @IsOptional()
  @IsString()
  @IsCalendarDate()
  from?: string;
}

export class OptometristsQueryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;
}
