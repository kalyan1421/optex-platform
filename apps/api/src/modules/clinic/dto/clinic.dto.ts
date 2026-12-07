import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { IsCalendarDate } from '../../appointments/dto/is-calendar-date';

/**
 * DTOs for the clinic (CR-01 R5). Field names are the `consultations` column
 * names (snake_case), the same convention `UploadPrescriptionDto` and the eye
 * records rows use. Numeric bounds mirror the CHECK constraints in
 * `0065_consultations.sql` so an out-of-range value is a 400 with a useful
 * message rather than a 400 from Postgres. `null` clears a field.
 */

/** `GET /clinic/appointments` */
export class ClinicScheduleQueryDto {
  @ApiPropertyOptional({ enum: ['today', 'upcoming', 'date'], default: 'today' })
  @IsOptional()
  @IsIn(['today', 'upcoming', 'date'])
  scope?: 'today' | 'upcoming' | 'date';

  @ApiPropertyOptional({ description: 'YYYY-MM-DD (Nairobi), used when scope=date' })
  @IsOptional()
  @IsCalendarDate()
  date?: string;
}

/** `POST /clinic/consultations` */
export class StartConsultationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  appointmentId!: string;
}

const text = (max: number) => [
  IsOptional(),
  ValidateIf((_, v) => v !== null),
  IsString(),
  MaxLength(max),
];
const num = (min: number, max: number, decimals: number) => [
  IsOptional(),
  ValidateIf((_, v) => v !== null),
  Type(() => Number),
  IsNumber({ maxDecimalPlaces: decimals }),
  Min(min),
  Max(max),
];
function apply(decorators: PropertyDecorator[]): PropertyDecorator {
  return (target, key) => decorators.forEach((d) => d(target, key));
}

/** `PATCH /clinic/consultations/:id` — save a draft. Every field optional. */
export class SaveConsultationDto {
  @ApiPropertyOptional({ nullable: true }) @apply(text(2000)) chief_complaint?: string | null;
  @ApiPropertyOptional({ nullable: true }) @apply(text(4000)) history?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '6/12' }) @apply(text(20)) va_unaided_od?:
    | string
    | null;
  @ApiPropertyOptional({ nullable: true }) @apply(text(20)) va_unaided_os?: string | null;
  @ApiPropertyOptional({ nullable: true, example: '6/6' }) @apply(text(20)) va_aided_od?:
    | string
    | null;
  @ApiPropertyOptional({ nullable: true }) @apply(text(20)) va_aided_os?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'mmHg' }) @apply(num(0, 80, 1)) iop_od?:
    | number
    | null;
  @ApiPropertyOptional({ nullable: true }) @apply(num(0, 80, 1)) iop_os?: number | null;

  @ApiPropertyOptional({ nullable: true }) @apply(num(-30, 30, 2)) sphere_od?: number | null;
  @ApiPropertyOptional({ nullable: true }) @apply(num(-30, 30, 2)) sphere_os?: number | null;
  @ApiPropertyOptional({ nullable: true }) @apply(num(-15, 15, 2)) cyl_od?: number | null;
  @ApiPropertyOptional({ nullable: true }) @apply(num(-15, 15, 2)) cyl_os?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(180)
  axis_od?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(180)
  axis_os?: number | null;

  @ApiPropertyOptional({ nullable: true }) @apply(num(0, 5, 2)) add_od?: number | null;
  @ApiPropertyOptional({ nullable: true }) @apply(num(0, 5, 2)) add_os?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'Monocular PD, mm' })
  @apply(num(15, 45, 1))
  pd_od?: number | null;
  @ApiPropertyOptional({ nullable: true }) @apply(num(15, 45, 1)) pd_os?: number | null;

  @ApiPropertyOptional({ nullable: true }) @apply(text(4000)) findings?: string | null;
  @ApiPropertyOptional({ nullable: true }) @apply(text(2000)) diagnosis?: string | null;
  @ApiPropertyOptional({ nullable: true }) @apply(text(2000)) recommendations?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'YYYY-MM-DD' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsCalendarDate()
  follow_up_date?: string | null;
}

/** `POST /clinic/consultations/:id/amend` */
export class AmendConsultationDto {
  @ApiProperty({
    description: 'Why the finalised record is being corrected (kept with the new version).',
  })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

/** `POST /clinic/consultations/:id/prescription` */
export class IssuePrescriptionDto {
  @ApiPropertyOptional({ description: 'YYYY-MM-DD; defaults to 24 months from today' })
  @IsOptional()
  @IsCalendarDate()
  validUntil?: string;

  @ApiPropertyOptional({
    description:
      'Lens advice printed on the prescription; defaults to the consultation recommendations',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  recommendations?: string;
}
