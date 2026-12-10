import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const INVENTORY_DEFAULT_LIMIT = 50;
export const INVENTORY_MAX_LIMIT = 200;

/**
 * Reads the RAW query value (`obj[key]`): with `enableImplicitConversion`
 * (main.ts) `value` has already been through `Boolean('false') === true`.
 * Anything other than true/false is passed on for `@IsBoolean` to reject.
 */
const toBoolean = ({ obj, key }: { obj: Record<string, unknown>; key: string }) => {
  const raw = obj[key];
  return raw === 'true' || raw === true ? true : raw === 'false' || raw === false ? false : raw;
};

/**
 * Query for `GET /admin/inventory`. The grid is paged by PRODUCT (one grid row
 * is one product across every branch column), so `limit` counts products, not
 * `inventory` rows.
 */
export class InventoryListQueryDto {
  @ApiPropertyOptional({ description: 'Page number (1-based).', default: 1, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  @IsOptional()
  page?: number = 1;

  @ApiPropertyOptional({
    description: 'Products per page.',
    default: INVENTORY_DEFAULT_LIMIT,
    minimum: 1,
    maximum: INVENTORY_MAX_LIMIT,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(INVENTORY_MAX_LIMIT)
  @IsOptional()
  limit?: number = INVENTORY_DEFAULT_LIMIT;

  @ApiPropertyOptional({ description: 'Product name or SKU contains this.', maxLength: 100 })
  @IsString()
  @MaxLength(100)
  @IsOptional()
  search?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Only products in this category.' })
  @IsUUID()
  @IsOptional()
  categoryId?: string;

  @ApiPropertyOptional({
    description:
      'true = only products with at least one low row (stock at or below its reorder point) in the branches the caller can see.',
  })
  @Transform(toBoolean)
  @IsBoolean()
  @IsOptional()
  lowStockOnly?: boolean;

  @ApiPropertyOptional({ description: 'true = include inactive (archived) products.' })
  @Transform(toBoolean)
  @IsBoolean()
  @IsOptional()
  includeInactive?: boolean;
}

/** A branch the inventory grid has columns for. */
export class InventoryBranchDto {
  @ApiProperty({ description: 'Branch id (uuid).', format: 'uuid' })
  id!: string;

  @ApiProperty({ description: 'Branch name.' })
  name!: string;
}

/** The product an inventory row belongs to, with its category name. */
export class InventoryProductDto {
  @ApiProperty({ description: 'Product id (uuid).', format: 'uuid' })
  id!: string;

  @ApiProperty({ description: 'Product name.' })
  name!: string;

  @ApiProperty({ description: 'Stock-keeping unit.' })
  sku!: string;

  @ApiProperty({ description: 'Category name, when the product has one.', nullable: true })
  category_name!: string | null;
}

/** One `inventory` row: stock of a product at a branch. */
export class InventoryItemDto {
  @ApiProperty({ description: 'Product id (uuid).', format: 'uuid' })
  product_id!: string;

  @ApiProperty({ description: 'Branch id (uuid).', format: 'uuid' })
  branch_id!: string;

  @ApiProperty({ description: 'Units in stock at this branch.' })
  stock!: number;

  @ApiProperty({ type: InventoryProductDto, description: 'The product.' })
  product!: InventoryProductDto;
}

/** Response for `GET /admin/inventory` — one page of the grid plus its branch columns. */
export class InventoryResponseDto {
  @ApiProperty({ type: [InventoryBranchDto], description: 'Active branches.' })
  branches!: InventoryBranchDto[];

  @ApiProperty({
    type: [InventoryProductDto],
    description:
      "This page's products, in display order (name). Includes a product with no stock rows yet.",
  })
  products!: InventoryProductDto[];

  @ApiProperty({
    type: [InventoryItemDto],
    description: "Per-product, per-branch stock for this page's products and the active branches.",
  })
  items!: InventoryItemDto[];

  @ApiProperty({ description: 'Products matching the filters, across all pages.' })
  total!: number;

  @ApiProperty({ description: 'Page number (1-based).' })
  page!: number;

  @ApiProperty({ description: 'Products per page.' })
  limit!: number;
}

/** One product/branch comparison of the stock cache to the serial projection. */
export class InventoryReconciliationItemDto {
  @ApiProperty({ format: 'uuid' })
  product_id!: string;

  @ApiProperty()
  product_name!: string;

  @ApiProperty()
  product_sku!: string;

  @ApiProperty({ format: 'uuid' })
  branch_id!: string;

  @ApiProperty()
  branch_name!: string;

  @ApiProperty()
  cached_stock!: number;

  @ApiProperty()
  serial_stock!: number;

  @ApiProperty({ description: 'cached_stock minus serial_stock; zero is reconciled.' })
  difference!: number;
}

export class InventoryReconciliationResponseDto {
  @ApiProperty({
    type: [InventoryReconciliationItemDto],
    description: 'Only the product/branch pairs whose cache differs from the serial count.',
  })
  items!: InventoryReconciliationItemDto[];

  @ApiProperty({ description: 'Product/branch pairs compared, matching or not.' })
  checked!: number;

  @ApiProperty({
    description: 'True only when every product/branch cache matches its in-stock serial count.',
  })
  reconciled!: boolean;
}
