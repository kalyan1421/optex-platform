import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsISO8601, IsOptional } from 'class-validator';

/**
 * Rolling time windows supported by the dashboard. Values map to a number of
 * days counted back from "now" (see `DashboardRangeDays`).
 */
export enum DashboardRange {
  Last7Days = '7d',
  Last30Days = '30d',
  Last90Days = '90d',
}

/** Number of days each {@link DashboardRange} spans. */
export const DASHBOARD_RANGE_DAYS: Record<DashboardRange, number> = {
  [DashboardRange.Last7Days]: 7,
  [DashboardRange.Last30Days]: 30,
  [DashboardRange.Last90Days]: 90,
};

/**
 * Query parameters for `GET /admin/dashboard`.
 * `range` defaults to a 30-day window when omitted. SPEC-12 B: `from` and/or
 * `to` select a custom window instead (same rules as `GET /admin/analytics`:
 * `to` is inclusive to end of day, max 366 days); `range` is then ignored and
 * the response reports `range: 'custom'`.
 */
export class DashboardQueryDto {
  @ApiPropertyOptional({
    description: 'Rolling window for the dashboard KPIs and time-series',
    enum: DashboardRange,
    default: DashboardRange.Last30Days,
  })
  @IsEnum(DashboardRange)
  @IsOptional()
  range: DashboardRange = DashboardRange.Last30Days;

  @ApiPropertyOptional({
    description: 'Custom window start (ISO-8601). Overrides `range` when set.',
    example: '2026-11-01',
  })
  @IsISO8601()
  @IsOptional()
  from?: string;

  @ApiPropertyOptional({
    description: 'Custom window end, inclusive (ISO-8601). Overrides `range` when set.',
    example: '2026-11-30',
  })
  @IsISO8601()
  @IsOptional()
  to?: string;
}
