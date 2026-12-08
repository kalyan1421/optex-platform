/**
 * SPEC-12 C — branch costs, branch P&L and clinic utilisation DTOs.
 * Response shapes are mirrored in `packages/api-client/src/finance.ts` —
 * change both together.
 */
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import type { BreakEven, CostKind } from '../pnl-math';
import { ReportRangeQueryDto } from './report-query.dto';
import type { ReportPeriod } from './report-response.dto';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const COST_KINDS = ['capex', 'opex'] as const;
const MAX_AMOUNT = 1_000_000_000_000;

// ─── branch costs ────────────────────────────────────────────────────────────

export class BranchCostQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: COST_KINDS })
  @IsOptional()
  @IsIn(COST_KINDS)
  kind?: CostKind;
}

export class CreateBranchCostDto {
  @ApiProperty()
  @IsUUID()
  branchId!: string;

  @ApiProperty({ enum: COST_KINDS })
  @IsIn(COST_KINDS)
  kind!: CostKind;

  @ApiProperty({ example: 'Rent', maxLength: 60 })
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @MinLength(1)
  @MaxLength(60)
  category!: string;

  @ApiProperty({ description: 'KES. For recurring rows, the amount per month.', example: 85000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_AMOUNT)
  amountKes!: number;

  @ApiProperty({ example: '2026-11-01' })
  @Matches(DATE_PATTERN, { message: 'incurredOn must be YYYY-MM-DD' })
  incurredOn!: string;

  @ApiPropertyOptional({ default: false, description: 'Opex only: a monthly amount' })
  @IsOptional()
  @IsBoolean()
  recurringMonthly?: boolean;

  @ApiPropertyOptional({ description: 'Recurring only: last day it applies (inclusive)' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(DATE_PATTERN, { message: 'endsOn must be YYYY-MM-DD' })
  endsOn?: string | null;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class UpdateBranchCostDto {
  @ApiPropertyOptional({ enum: COST_KINDS })
  @IsOptional()
  @IsIn(COST_KINDS)
  kind?: CostKind;

  @ApiPropertyOptional({ maxLength: 60 })
  @IsOptional()
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @MinLength(1)
  @MaxLength(60)
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_AMOUNT)
  amountKes?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(DATE_PATTERN, { message: 'incurredOn must be YYYY-MM-DD' })
  incurredOn?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  recurringMonthly?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(DATE_PATTERN, { message: 'endsOn must be YYYY-MM-DD' })
  endsOn?: string | null;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export interface BranchCost {
  id: string;
  branchId: string;
  branchName: string | null;
  kind: CostKind;
  category: string;
  amountKes: number;
  incurredOn: string;
  recurringMonthly: boolean;
  endsOn: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

// ─── P&L ─────────────────────────────────────────────────────────────────────

export class BranchPnlQueryDto extends ReportRangeQueryDto {}

export interface BranchPnlRow {
  /** null for "Unattributed" (orders with no fulfilling branch). */
  branchId: string | null;
  branchName: string;
  isActive: boolean;
  /** True when the branch has at least one cost entry. */
  hasCostData: boolean;
  orders: number;
  unitsSold: number;
  /** Order totals net of refunds, incl. VAT — matches Branch Ranking. */
  revenueInclVatKes: number;
  /** P&L revenue: excl. VAT, after discounts, incl. delivery, net of refunds. */
  revenueKes: number;
  /** 0092 COGS: GRN cost of the serials sold; units with no cost add nothing. */
  cogsKes: number;
  costedUnits: number;
  /** costedUnits ÷ unitsSold, %. Below 100 means COGS is understated. */
  costCoveragePct: number | null;
  grossMarginKes: number;
  grossMarginPct: number | null;
  opexKes: number;
  operatingProfitKes: number;
  operatingMarginPct: number | null;
  capexToDateKes: number;
  /** First cost entry date — where the cumulative figures start. */
  investmentStart: string | null;
  cumulativeOperatingProfitKes: number;
  roiPct: number | null;
  breakEven: BreakEven;
}

export interface BranchPnlTotals {
  revenueInclVatKes: number;
  revenueKes: number;
  cogsKes: number;
  grossMarginKes: number;
  opexKes: number;
  operatingProfitKes: number;
  capexToDateKes: number;
}

export interface BranchPnlResponse {
  period: ReportPeriod;
  /** False when no branch has any cost entry: the report shows "no cost data". */
  hasCostData: boolean;
  totals: BranchPnlTotals;
  items: BranchPnlRow[];
}

// ─── clinic utilisation ──────────────────────────────────────────────────────

export class ClinicUtilisationQueryDto extends ReportRangeQueryDto {
  @ApiPropertyOptional({ description: 'Ignored for branch-scoped staff (always their branch).' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export interface ClinicUtilisationRow {
  branchId: string;
  branchName: string;
  /**
   * null on the branch total row and the "Unassigned" row (bookings with no
   * optometrist).
   */
  optometristId: string | null;
  optometristName: string | null;
  kind: 'branch' | 'optometrist' | 'unassigned';
  /** Bookable slots in the range; null on the "Unassigned" row. */
  availableSlots: number | null;
  /** Non-cancelled appointments in the range. */
  booked: number;
  /** Grid slots those bookings take (longer consultation types take several). */
  bookedSlots: number;
  completed: number;
  noShow: number;
  /** bookedSlots ÷ availableSlots, %. */
  utilisationPct: number | null;
  /** noShow ÷ (completed + noShow), %. */
  noShowPct: number | null;
}

export interface ClinicUtilisationResponse {
  period: ReportPeriod;
  branchId: string | null;
  scoped: boolean;
  items: ClinicUtilisationRow[];
}
