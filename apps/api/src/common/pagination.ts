import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/**
 * Server-side pagination for admin lists (wave 3, admin-ops). Replaces the
 * hard `.limit(500)` caps (audit F-14) with real pages, so a list never
 * silently stops at row 500 and the admin panel no longer filters client-side.
 *
 * Response shape is the one admin orders already uses (`PaginatedOrders`):
 * `{ data, page, pageSize, total, totalPages }`.
 */
export interface Paginated<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/**
 * Base query DTO: `page`, `pageSize`, `search`, `sortDir`. Each list extends
 * it and declares its own `sort` with `@IsIn([...])`, so an unknown column is
 * a 400 rather than a value interpolated into `.order()`.
 */
export class AdminListQueryDto {
  @ApiPropertyOptional({ description: 'Page number (1-based)', default: 1, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  @IsOptional()
  page?: number = 1;

  @ApiPropertyOptional({
    description: 'Page size',
    default: DEFAULT_PAGE_SIZE,
    minimum: 1,
    maximum: MAX_PAGE_SIZE,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  @IsOptional()
  pageSize?: number = DEFAULT_PAGE_SIZE;

  @ApiPropertyOptional({ description: 'Case-insensitive free-text search', maxLength: 100 })
  @IsString()
  @MaxLength(100)
  @IsOptional()
  search?: string;

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsIn(['asc', 'desc'])
  @IsOptional()
  sortDir?: 'asc' | 'desc';
}

/** Inclusive PostgREST `.range(from, to)` bounds for a page. */
export function pageRange(
  page: number | undefined,
  pageSize: number | undefined,
): { page: number; pageSize: number; from: number; to: number } {
  const p = Number.isInteger(page) && (page as number) >= 1 ? (page as number) : 1;
  const raw = Number.isInteger(pageSize) && (pageSize as number) >= 1 ? (pageSize as number) : 0;
  const size = raw === 0 ? DEFAULT_PAGE_SIZE : Math.min(raw, MAX_PAGE_SIZE);
  const from = (p - 1) * size;
  return { page: p, pageSize: size, from, to: from + size - 1 };
}

export function paginated<T>(
  data: T[],
  page: number,
  pageSize: number,
  total: number | null | undefined,
): Paginated<T> {
  const t = Math.max(total ?? data.length, 0);
  return { data, page, pageSize, total: t, totalPages: Math.max(1, Math.ceil(t / pageSize)) };
}

/**
 * Maps a validated public sort key to a column. Falls back to `fallback` for
 * an absent key, so the DTO's `@IsIn` is the only gate on what is accepted.
 */
export function resolveSort<K extends string>(
  sort: K | undefined,
  columns: Record<K, string>,
  fallback: K,
  sortDir: 'asc' | 'desc' | undefined,
  defaultDir: 'asc' | 'desc' = 'desc',
): { column: string; ascending: boolean } {
  const key = sort && Object.prototype.hasOwnProperty.call(columns, sort) ? sort : fallback;
  return { column: columns[key], ascending: (sortDir ?? defaultDir) === 'asc' };
}
