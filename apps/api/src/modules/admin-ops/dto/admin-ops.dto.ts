import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsISO8601, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/** Query for `GET /admin/analytics/cancellation-reasons` (SPEC-06 R8). */
export class CancellationReasonsQueryDto {
  @ApiPropertyOptional({ description: 'Inclusive start (ISO date). Defaults to 30 days ago.' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({
    description: 'Inclusive end (ISO date; a bare date = whole day). Defaults to now.',
  })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({
    enum: ['day', 'week', 'month'],
    description: 'Period grouping. Defaults by span: ≤31 days → day, ≤6 months → week, else month.',
  })
  @IsOptional()
  @IsIn(['day', 'week', 'month'])
  bucket?: 'day' | 'week' | 'month';
}

/** Body for `POST /admin/customers/:id/notes`. */
export class AddCustomerNoteDto {
  @ApiProperty({
    minLength: 1,
    maxLength: 2000,
    example: 'Prefers WhatsApp; collects for her father.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  body!: string;
}
