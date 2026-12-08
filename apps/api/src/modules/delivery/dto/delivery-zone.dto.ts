import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** Body for `POST /admin/delivery/zones` (SPEC-12 F). */
export class CreateDeliveryZoneDto {
  @ApiProperty({ example: 'Nairobi Metro' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ type: [String], example: ['Nairobi', 'Kiambu'] })
  @IsArray()
  @ArrayMaxSize(47)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  counties!: string[];

  @ApiProperty({ description: 'Home-delivery fee, whole KES', example: 300 })
  @IsInt()
  @Min(0)
  @Max(100_000)
  feeKes!: number;

  @ApiPropertyOptional({
    description: 'Subtotal from which the base fee is waived; null = never free',
    nullable: true,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000_000)
  freeFromKes?: number | null;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  sameDayAvailable?: boolean;

  @ApiPropertyOptional({ description: 'Added to the base fee for same-day', nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000)
  sameDayFeeKes?: number | null;

  @ApiPropertyOptional({
    description: 'Nairobi time `HH:MM`; same-day only before it. null = no cutoff',
    example: '14:00',
    nullable: true,
  })
  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'sameDayCutoff must be HH:MM (24-hour)' })
  sameDayCutoff?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/** Body for `PATCH /admin/delivery/zones/:id`. */
export class UpdateDeliveryZoneDto extends PartialType(CreateDeliveryZoneDto) {}

/** Body for `POST /admin/delivery/stations`. */
export class CreatePickupStationDto {
  @ApiProperty()
  @IsUUID()
  zoneId!: string;

  @ApiProperty({ example: 'Wells Fargo Westlands' })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name!: string;

  @ApiProperty({ example: 'Sarit Centre, Westlands, Nairobi' })
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  address!: string;

  @ApiPropertyOptional({ default: 'Wells Fargo' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  provider?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/** Body for `PATCH /admin/delivery/stations/:id`. */
export class UpdatePickupStationDto extends PartialType(CreatePickupStationDto) {}
