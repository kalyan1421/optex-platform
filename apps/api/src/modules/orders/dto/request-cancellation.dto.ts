import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { CUSTOMER_REASON_CODES, type CancellationReasonCode } from '../cancellation-reasons';

/**
 * Body for `POST /api/orders/:id/cancellation`.
 *
 * The reason is optional by design (SPEC-06 R1) — requiring it would cost
 * requests from customers who just want the order stopped. When given it is
 * the highest-signal product feedback Optex gets for free, which is why R8
 * reports on it.
 */
export class RequestCancellationDto {
  @ApiPropertyOptional({
    description: 'Why the customer wants to cancel. Optional, free text.',
    example: 'Ordered the wrong frame size',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({
    enum: CUSTOMER_REASON_CODES,
    description:
      'SPEC-06 R8: the reason picked from the fixed list. Optional; free text goes in `reason`.',
    example: 'wrong_size_or_style',
  })
  @IsOptional()
  @IsIn(CUSTOMER_REASON_CODES as unknown as string[])
  reasonCode?: CancellationReasonCode;
}
