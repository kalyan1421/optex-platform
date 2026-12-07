import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export const ATTENTION_OUTCOMES = ['refunded_manually', 'no_action'] as const;
export type AttentionOutcome = (typeof ATTENTION_OUTCOMES)[number];

/**
 * C6: `POST /admin/payments/attention/resolve`. Identify the item by the order
 * (paid-and-cancelled) or the transaction (late payment, reversal) — at least
 * one is required, which the service checks.
 */
export class ResolveAttentionDto {
  @ApiPropertyOptional({ description: 'Order the decision is about (paid-and-cancelled items)' })
  @IsUUID()
  @IsOptional()
  orderId?: string;

  @ApiPropertyOptional({
    description: 'M-Pesa or Pesapal transaction id (late payments, reversals)',
  })
  @IsUUID()
  @IsOptional()
  transactionId?: string;

  @ApiProperty({ enum: ATTENTION_OUTCOMES })
  @IsIn(ATTENTION_OUTCOMES as unknown as string[])
  outcome!: AttentionOutcome;

  @ApiProperty({ description: 'Why — kept in the audit log', minLength: 3, maxLength: 1000 })
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  note!: string;
}
