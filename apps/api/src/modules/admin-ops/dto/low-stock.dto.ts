import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsUUID, Max, Min, ValidateIf } from 'class-validator';
import { AdminListQueryDto } from '../../../common/pagination';
import { MAX_REORDER_POINT } from '../stock-threshold';

export const LOW_STOCK_SORTS = ['shortfall', 'stock', 'product_name', 'branch_name'] as const;
export type LowStockSort = (typeof LOW_STOCK_SORTS)[number];

/** Query for `GET /admin/inventory/low-stock`. */
export class LowStockQueryDto extends AdminListQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Only this branch (ignored for branch-scoped callers, who always see their own).',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    description: 'true = every stock row with its reorder point (for editing), not only low ones.',
  })
  @IsOptional()
  // Reads the raw query value (`obj[key]`): with implicit conversion on,
  // `value` has already been coerced, and Boolean('false') is true.
  @Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }) => {
    const raw = obj[key];
    return raw === 'true' || raw === true ? true : raw === 'false' || raw === false ? false : raw;
  })
  @IsBoolean()
  includeAll?: boolean;

  @ApiPropertyOptional({ enum: LOW_STOCK_SORTS, default: 'shortfall' })
  @IsOptional()
  @IsIn(LOW_STOCK_SORTS)
  sort?: LowStockSort;
}

/**
 * Body for `PUT /admin/inventory/reorder-point`. With `branchId` it sets that
 * branch's override; without, the product default. `reorderPoint: null`
 * clears it (falls back to the next level).
 */
export class SetReorderPointDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  branchId?: string | null;

  @ApiProperty({ nullable: true, minimum: 0, maximum: MAX_REORDER_POINT })
  @ValidateIf((o: SetReorderPointDto) => o.reorderPoint !== null)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_REORDER_POINT)
  reorderPoint!: number | null;
}

/** Body for `PUT /admin/inventory/low-stock/settings` (unscoped callers only). */
export class LowStockSettingsDto {
  @ApiPropertyOptional({ minimum: 0, maximum: MAX_REORDER_POINT })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_REORDER_POINT)
  defaultReorderPoint?: number;

  @ApiPropertyOptional({ description: 'Send the daily low-stock email to managers.' })
  @IsOptional()
  @IsBoolean()
  dailyAlert?: boolean;
}

export interface LowStockItemView {
  productId: string;
  productName: string;
  sku: string;
  branchId: string;
  branchName: string;
  stock: number;
  reorderPoint: number;
  reorderPointSource: 'branch' | 'product' | 'default';
  shortfall: number;
  isLow: boolean;
}

export interface LowStockSettingsView {
  defaultReorderPoint: number;
  dailyAlert: boolean;
}
