// SPEC-12 C — branch costs, branch P&L and clinic utilisation.
// Mirrors `apps/api/src/modules/reports/dto/branch-pnl.dto.ts` and
// `pnl-math.ts` — change both together. Dates are inclusive `YYYY-MM-DD`
// calendar days in Africa/Nairobi.

export type BranchCostKind = 'capex' | 'opex';

export interface BranchCost {
  id: string;
  branchId: string;
  branchName: string | null;
  kind: BranchCostKind;
  category: string;
  /** KES. For recurring rows, the amount per month. */
  amountKes: number;
  incurredOn: string;
  /** Opex only: a monthly amount, pro-rated by day in reports. */
  recurringMonthly: boolean;
  /** Recurring only: last day it applies (inclusive); null = still running. */
  endsOn: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBranchCostInput {
  branchId: string;
  kind: BranchCostKind;
  category: string;
  amountKes: number;
  incurredOn: string;
  recurringMonthly?: boolean;
  endsOn?: string | null;
  note?: string | null;
}

export type UpdateBranchCostInput = Partial<Omit<CreateBranchCostInput, 'branchId'>>;

export interface BranchCostQuery {
  branchId?: string;
  kind?: BranchCostKind;
}

export type BreakEvenStatus =
  | 'no_capex'
  | 'recovered'
  | 'insufficient_data'
  | 'not_yet_profitable'
  | 'estimate';

export interface BreakEven {
  status: BreakEvenStatus;
  basisMonths: number;
  avgMonthlyOperatingProfitKes: number | null;
  paybackMonths: number | null;
  monthsRemaining: number | null;
  /** `YYYY-MM-01` */
  estimatedMonth: string | null;
}

export interface BranchPnlRow {
  /** null for "Unattributed" (orders with no fulfilling branch). */
  branchId: string | null;
  branchName: string;
  isActive: boolean;
  hasCostData: boolean;
  orders: number;
  unitsSold: number;
  revenueInclVatKes: number;
  /** Excl. VAT, after discounts, incl. delivery, net of refunds. */
  revenueKes: number;
  cogsKes: number;
  costedUnits: number;
  costCoveragePct: number | null;
  grossMarginKes: number;
  grossMarginPct: number | null;
  opexKes: number;
  operatingProfitKes: number;
  operatingMarginPct: number | null;
  capexToDateKes: number;
  investmentStart: string | null;
  cumulativeOperatingProfitKes: number;
  roiPct: number | null;
  breakEven: BreakEven;
}

export interface BranchPnlResponse {
  period: { from: string; to: string; days: number };
  hasCostData: boolean;
  totals: {
    revenueInclVatKes: number;
    revenueKes: number;
    cogsKes: number;
    grossMarginKes: number;
    opexKes: number;
    operatingProfitKes: number;
    capexToDateKes: number;
  };
  items: BranchPnlRow[];
}

export interface ReportRangeQuery {
  from?: string;
  to?: string;
}

export interface ClinicUtilisationQuery extends ReportRangeQuery {
  branchId?: string;
}

export interface ClinicUtilisationRow {
  branchId: string;
  branchName: string;
  optometristId: string | null;
  optometristName: string | null;
  kind: 'branch' | 'optometrist' | 'unassigned';
  availableSlots: number | null;
  booked: number;
  bookedSlots: number;
  completed: number;
  noShow: number;
  utilisationPct: number | null;
  noShowPct: number | null;
}

export interface ClinicUtilisationResponse {
  period: { from: string; to: string; days: number };
  branchId: string | null;
  scoped: boolean;
  items: ClinicUtilisationRow[];
}

export interface FinanceApi {
  /** Permission `finance.costs` (super_admin, accountant). */
  branchCosts: {
    /** `GET /admin/reports/branch-costs` */
    list: (query?: BranchCostQuery) => Promise<BranchCost[]>;
    /** `POST /admin/reports/branch-costs` */
    create: (input: CreateBranchCostInput) => Promise<BranchCost>;
    /** `PATCH /admin/reports/branch-costs/:id` */
    update: (id: string, input: UpdateBranchCostInput) => Promise<BranchCost>;
    /** `DELETE /admin/reports/branch-costs/:id` */
    remove: (id: string) => Promise<void>;
  };
  /** `GET /admin/reports/branches/pnl` — `finance.costs`. */
  branchPnl: (query?: ReportRangeQuery) => Promise<BranchPnlResponse>;
  /** `GET /admin/reports/branches/pnl/export` → CSV text. */
  branchPnlCsv: (query?: ReportRangeQuery) => Promise<string>;
  /** `GET /admin/reports/clinic-utilisation` — `reports.read`. */
  clinicUtilisation: (query?: ClinicUtilisationQuery) => Promise<ClinicUtilisationResponse>;
  /** `GET /admin/reports/clinic-utilisation/export` → CSV text. */
  clinicUtilisationCsv: (query?: ClinicUtilisationQuery) => Promise<string>;
}

type FinanceRequest = <T>(
  path: string,
  options?: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    query?: Record<string, string | number | undefined>;
    responseType?: 'json' | 'text';
  },
) => Promise<T>;

const enc = encodeURIComponent;

export function createFinanceApi(request: FinanceRequest): FinanceApi {
  return {
    branchCosts: {
      list: (query) =>
        request<BranchCost[]>('/admin/reports/branch-costs', { query: { ...query } }),
      create: (input) =>
        request<BranchCost>('/admin/reports/branch-costs', { method: 'POST', body: input }),
      update: (id, input) =>
        request<BranchCost>(`/admin/reports/branch-costs/${enc(id)}`, {
          method: 'PATCH',
          body: input,
        }),
      remove: (id) => request<void>(`/admin/reports/branch-costs/${enc(id)}`, { method: 'DELETE' }),
    },
    branchPnl: (query) =>
      request<BranchPnlResponse>('/admin/reports/branches/pnl', { query: { ...query } }),
    branchPnlCsv: (query) =>
      request<string>('/admin/reports/branches/pnl/export', {
        query: { ...query },
        responseType: 'text',
      }),
    clinicUtilisation: (query) =>
      request<ClinicUtilisationResponse>('/admin/reports/clinic-utilisation', {
        query: { ...query },
      }),
    clinicUtilisationCsv: (query) =>
      request<string>('/admin/reports/clinic-utilisation/export', {
        query: { ...query },
        responseType: 'text',
      }),
  };
}
