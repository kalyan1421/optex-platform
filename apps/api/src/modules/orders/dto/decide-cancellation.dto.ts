import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { STAFF_REASON_CODES, type CancellationReasonCode } from '../cancellation-reasons';

/** Body for `PATCH /api/admin/cancellations/:id/approve`. */
export class ApproveCancellationDto {
  @ApiPropertyOptional({
    description:
      'Required when the order is already paid. Confirms the admin understands that cancelling does not refund the customer — client policy is "no refunds" (SPEC-06 R5).',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  acknowledgePaid?: boolean;
}

/** Body for `PATCH /api/admin/cancellations/:id/decline`. */
export class DeclineCancellationDto {
  @ApiPropertyOptional({
    description: 'Why the request was declined. Shown to the customer.',
    example: 'The frames have already been picked and packed.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

/**
 * Body for `PATCH /api/admin/orders/:id/cancel` — SPEC-06 R3, the phone-call
 * path. An admin cancels an order with no customer-submitted request behind
 * it, so there is no request row's `reason` to fall back on.
 */
export class AdminDirectCancelDto {
  @ApiPropertyOptional({
    description: 'Why the order was cancelled. Shown to the customer and kept on the order.',
    example: 'Customer called the branch and asked to cancel — frame out of stock.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({
    enum: STAFF_REASON_CODES,
    description: 'SPEC-06 R8: reason code from the fixed list; `reason` carries any free text.',
    example: 'out_of_stock',
  })
  @IsOptional()
  @IsIn(STAFF_REASON_CODES as unknown as string[])
  reasonCode?: CancellationReasonCode;

  @ApiPropertyOptional({
    description:
      'Required when the order is already paid. Confirms the admin understands that cancelling does not refund the customer — client policy is "no refunds" (SPEC-06 R5).',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  acknowledgePaid?: boolean;
}
