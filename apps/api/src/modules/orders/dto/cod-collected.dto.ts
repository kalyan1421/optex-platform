import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/** C8: body for `POST /admin/orders/:id/cod-collected`. */
export class CodCollectedDto {
  @ApiPropertyOptional({
    description: 'e.g. who collected it, or a till slip number',
    maxLength: 500,
  })
  @IsString()
  @MaxLength(500)
  @IsOptional()
  note?: string;
}
