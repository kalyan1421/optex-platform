import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { AdminListQueryDto } from '../../../common/pagination';
import { REFUND_METHODS, type RefundMethod } from '../refund-math';

/** `POST /admin/orders/:id/refunds` — record a refund paid outside the system. */
export class RecordRefundDto {
  @ApiProperty({ description: 'Amount paid back, KES (up to 2 decimals)', minimum: 0.01 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0.01)
  amountKes!: number;

  @ApiProperty({ enum: REFUND_METHODS })
  @IsIn(REFUND_METHODS as unknown as string[])
  method!: RefundMethod;

  @ApiPropertyOptional({
    description: 'External reference: M-Pesa code, bank transaction id, cash receipt number',
    maxLength: 120,
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;

  @ApiPropertyOptional({ description: 'Why the refund was given', maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;

  @ApiPropertyOptional({
    description: 'When the money was paid back (ISO-8601). Defaults to now; not in the future.',
  })
  @IsOptional()
  @IsISO8601()
  refundedAt?: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `GET /admin/payments/refunds` (and `/export`). */
export class ListRefundsQueryDto extends AdminListQueryDto {
  @ApiPropertyOptional({ enum: REFUND_METHODS })
  @IsOptional()
  @IsIn(REFUND_METHODS as unknown as string[])
  method?: RefundMethod;

  @ApiPropertyOptional({ description: 'Refunded on or after (YYYY-MM-DD)' })
  @IsOptional()
  @Matches(DATE)
  from?: string;

  @ApiPropertyOptional({ description: 'Refunded on or before (YYYY-MM-DD, inclusive)' })
  @IsOptional()
  @Matches(DATE)
  to?: string;
}

export interface OrderRefundView {
  id: string;
  orderId: string;
  orderNumber: string | null;
  amountKes: number;
  method: RefundMethod;
  reference: string | null;
  note: string | null;
  refundedAt: string;
  recordedByRole: string | null;
  createdAt: string;
}

export interface RecordRefundResult {
  refund: OrderRefundView;
  order: {
    id: string;
    totalKes: number;
    refundedKes: number;
    paymentStatus: 'refunded' | 'partially_refunded';
  };
}
