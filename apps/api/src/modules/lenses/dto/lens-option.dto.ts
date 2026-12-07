import { ApiProperty, ApiPropertyOptional, PartialType, OmitType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** Body for `POST /admin/lens-options`. */
export class CreateLensOptionDto {
  @ApiProperty({ example: 'polarised', description: 'Stable key: lowercase, digits, underscores' })
  @Matches(/^[a-z0-9_]{2,40}$/)
  code!: string;

  @ApiProperty({ enum: ['vision', 'coating'] })
  @IsIn(['vision', 'coating'])
  kind!: 'vision' | 'coating';

  @ApiProperty({ example: 'Polarised' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiProperty({ description: 'Whole KES', example: 1500 })
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  priceKes!: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requiresPrescription?: boolean;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  sort?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/** Body for `PATCH /admin/lens-options/:id` — `code` and `kind` are fixed once created. */
export class UpdateLensOptionDto extends PartialType(
  OmitType(CreateLensOptionDto, ['code', 'kind'] as const),
) {}

/** Body for `PUT /admin/delivery/settings`. */
export class UpdateDeliverySettingsDto {
  @ApiProperty({ description: 'Flat home-delivery fee, whole KES', example: 300 })
  @IsInt()
  @Min(0)
  @Max(100_000)
  flatFeeKes!: number;

  @ApiProperty({
    description: 'Subtotal at which delivery becomes free (whole KES); null = never free',
    nullable: true,
    example: 5000,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000_000)
  freeOverKes!: number | null;

  @ApiProperty()
  @IsBoolean()
  nairobiSameDay!: boolean;

  @ApiProperty()
  @IsBoolean()
  pickupInStore!: boolean;
}
