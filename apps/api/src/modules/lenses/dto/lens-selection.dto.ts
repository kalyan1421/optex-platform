import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsBoolean, IsOptional, IsUUID, ValidateIf } from 'class-validator';
import { MAX_COATINGS } from '../lens-pricing';

/**
 * A customer's lens choice for one cart line: ids only. Prices are never
 * accepted — the API and `place_order` look them up from `lens_options`.
 */
export class LensSelectionDto {
  @ApiProperty({ description: "`lens_options.id` of kind 'vision'" })
  @IsUUID()
  visionId!: string;

  @ApiPropertyOptional({ type: [String], description: "`lens_options.id`s of kind 'coating'" })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_COATINGS)
  @IsUUID('all', { each: true })
  coatingIds?: string[];

  @ApiPropertyOptional({
    description: 'An existing prescription of the caller (when the lens type needs one)',
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  prescriptionId?: string | null;

  @ApiPropertyOptional({ description: '"I\'ll send my prescription later"' })
  @IsOptional()
  @IsBoolean()
  prescriptionLater?: boolean;
}
