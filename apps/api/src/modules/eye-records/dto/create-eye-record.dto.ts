import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * Body for `POST /eye-records`.
 *
 * Every prescription field is optional: the intake form tells the customer to
 * "leave blank if you'd rather we test fresh", so a record carrying only
 * identity and history is a normal submission, not a malformed one.
 *
 * Numeric bounds mirror the CHECK constraints and column precision in
 * `0037_eye_records.sql` — `numeric(4,2)` cannot hold a value outside
 * ±99.99, and rejecting at the edge here gives a 400 with a useful message
 * instead of a 500 from Postgres.
 */
export class CreateEyeRecordDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The eye_test appointment booked alongside this intake.',
  })
  @IsOptional()
  @IsUUID()
  appointmentId?: string;

  @ApiProperty({ example: 'Amina Wanjiru' })
  @IsString()
  @MaxLength(200)
  fullName!: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 120 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120)
  age?: number;

  @ApiProperty({ example: '+254700123456' })
  @IsString()
  @Matches(/^[+\d][\d\s-]{6,19}$/, { message: 'phone must be a valid phone number' })
  phone!: string;

  @ApiPropertyOptional({ format: 'email' })
  @IsOptional()
  @IsEmail()
  @MaxLength(320)
  email?: string;

  @ApiPropertyOptional({ example: 'Female' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  gender?: string;

  @ApiPropertyOptional({
    type: [String],
    description: 'Selected health-history labels, e.g. ["Diabetes","Glaucoma"].',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  @ArrayMaxSize(30)
  conditions?: string[];

  @ApiPropertyOptional({ description: 'Free-text past prescriptions or notes.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  historyNotes?: string;

  // The customer copies these from their own card. The limits are wider than
  // what our lab makes (`MANUAL_POWER_LIMITS`), so an unusual but real
  // prescription is accepted and a slip such as -99 is not. The app and
  // `apps/web/lib/rx-number.js` check the same ones before sending.
  @ApiPropertyOptional({ minimum: -30, maximum: 30 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(-30)
  @Max(30)
  sphereOd?: number;

  @ApiPropertyOptional({ minimum: -30, maximum: 30 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(-30)
  @Max(30)
  sphereOs?: number;

  @ApiPropertyOptional({ minimum: -12, maximum: 12 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(-12)
  @Max(12)
  cylOd?: number;

  @ApiPropertyOptional({ minimum: -12, maximum: 12 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(-12)
  @Max(12)
  cylOs?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 180 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(180)
  axisOd?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 180 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(180)
  axisOs?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 5 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(5)
  addOd?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 5 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(5)
  addOs?: number;

  @ApiPropertyOptional({ minimum: 20, maximum: 80 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(20)
  @Max(80)
  pdOd?: number;

  @ApiPropertyOptional({ minimum: 20, maximum: 80 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(20)
  @Max(80)
  pdOs?: number;
}
