import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const PRODUCT_GROUPS = ['product', 'brand', 'category'] as const;
export type ProductGroup = (typeof PRODUCT_GROUPS)[number];

export const PRODUCT_SORTS = [
  'name',
  'units',
  'revenue',
  'orders',
  'returns',
  'asp',
  'stock',
  'sellThrough',
  'daysOfCover',
  'lastSold',
  'margin',
  'marginPct',
] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];

export const PRODUCT_ONLY = ['all', 'sold', 'unsold', 'never_sold'] as const;
export type ProductOnly = (typeof PRODUCT_ONLY)[number];

export const BRANCH_SORTS = [
  'rank',
  'name',
  'revenue',
  'orders',
  'aov',
  'units',
  'codShare',
  'conversion',
  'change',
] as const;
export type BranchSort = (typeof BRANCH_SORTS)[number];

export const SORT_DIRS = ['asc', 'desc'] as const;
export type SortDir = (typeof SORT_DIRS)[number];

/** `from`/`to` shared by both reports. Inclusive Nairobi calendar dates. */
export class ReportRangeQueryDto {
  @ApiPropertyOptional({
    description: 'Inclusive first day (YYYY-MM-DD, Nairobi). Defaults to 30 days ending `to`.',
    example: '2026-11-01',
  })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({
    description: 'Inclusive last day (YYYY-MM-DD, Nairobi). Defaults to today.',
    example: '2026-11-30',
  })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'to must be YYYY-MM-DD' })
  to?: string;
}

/** Query for `GET /admin/reports/products` (and `/export`). */
export class ProductReportQueryDto extends ReportRangeQueryDto {
  @ApiPropertyOptional({
    description:
      'Restrict to one branch (orders fulfilled there, stock held there). Ignored for branch-scoped staff, who always see their own branch.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: PRODUCT_GROUPS, default: 'product' })
  @IsOptional()
  @IsIn(PRODUCT_GROUPS)
  groupBy?: ProductGroup;

  @ApiPropertyOptional({ enum: PRODUCT_SORTS, default: 'revenue' })
  @IsOptional()
  @IsIn(PRODUCT_SORTS)
  sort?: ProductSort;

  @ApiPropertyOptional({ enum: SORT_DIRS, default: 'desc' })
  @IsOptional()
  @IsIn(SORT_DIRS)
  dir?: SortDir;

  @ApiPropertyOptional({
    enum: PRODUCT_ONLY,
    default: 'all',
    description:
      '`sold`: sold in the range · `unsold`: not sold in the range · `never_sold`: no sale ever (up to `to`)',
  })
  @IsOptional()
  @IsIn(PRODUCT_ONLY)
  only?: ProductOnly;

  @ApiPropertyOptional({ description: 'Match on name, SKU, brand or category', maxLength: 100 })
  @IsOptional()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;
}

/** Query for `GET /admin/reports/branches` (and `/export`). */
export class BranchReportQueryDto extends ReportRangeQueryDto {
  @ApiPropertyOptional({ enum: BRANCH_SORTS, default: 'rank' })
  @IsOptional()
  @IsIn(BRANCH_SORTS)
  sort?: BranchSort;

  @ApiPropertyOptional({ enum: SORT_DIRS, description: 'Defaults to asc for rank/name, else desc' })
  @IsOptional()
  @IsIn(SORT_DIRS)
  dir?: SortDir;

  @ApiPropertyOptional({
    description: 'Days after an appointment in which an order counts as converted',
    default: 30,
    minimum: 0,
    maximum: 180,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(180)
  conversionDays?: number;
}
