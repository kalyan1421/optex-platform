// SPEC-12 B — admin data tools: CSV exports, product CSV import, image sizes.

import type { AdminAppointmentQuery, AdminAuditLogQuery, AnalyticsQuery } from './types';
import type { AdminCustomersQuery } from './admin-ops';

/**
 * `products.image_variants` (migration 0099): per main image URL, the URL of
 * each size. Keys: `original`, `1200`, `800`, `400`, `200`.
 */
export type ProductImageVariants = Record<string, Partial<Record<ProductImageSize, string>>>;
export type ProductImageSize = 'original' | '1200' | '800' | '400' | '200';

export interface ProductImportIssue {
  /** Line number in the file (the header is line 1). */
  row: number;
  sku: string | null;
  messages: string[];
}

/** `POST /admin/products/import` response. */
export interface ProductImportReport {
  dryRun: boolean;
  committed: boolean;
  summary: {
    totalRows: number;
    validRows: number;
    invalidRows: number;
    toCreate: number;
    toUpdate: number;
    stockUnits: number;
  };
  fileErrors: string[];
  errors: ProductImportIssue[];
  warnings: ProductImportIssue[];
  /** Set after a commit: what the database did. */
  result?: { created: number; updated: number; stockUnits: number };
}

export interface DataToolsApi {
  /** `GET /admin/customers/export` — the list's filters and branch scope, CSV text. */
  customersCsv: (query?: AdminCustomersQuery) => Promise<string>;
  /** `GET /admin/appointments/export` — the list's filters and branch scope, CSV text. */
  appointmentsCsv: (query?: AdminAppointmentQuery) => Promise<string>;
  /** `GET /admin/analytics/export` — the analytics report for the range, CSV text. */
  analyticsCsv: (query?: AnalyticsQuery) => Promise<string>;
  /** `GET /admin/audit-log/export` — the viewer's filters, CSV text. */
  auditLogCsv: (query?: AdminAuditLogQuery) => Promise<string>;
  /** `GET /admin/products/import/template` — header row incl. one stock column per branch. */
  productImportTemplate: () => Promise<string>;
  /**
   * `POST /admin/products/import?dryRun=` (multipart `file`). `dryRun`
   * defaults to true; a commit with errors is refused with 422
   * `IMPORT_HAS_ERRORS` and writes nothing.
   */
  importProducts: (file: Blob, options?: { dryRun?: boolean }) => Promise<ProductImportReport>;
}

type DataToolsRequest = <T>(
  path: string,
  options?: {
    method?: 'GET' | 'POST';
    form?: FormData;
    query?: Record<string, string | number | boolean | undefined | null>;
    responseType?: 'json' | 'text';
  },
) => Promise<T>;

type Query = Record<string, string | number | boolean | undefined | null>;

export function createDataToolsApi(request: DataToolsRequest): DataToolsApi {
  const csv = (path: string, query?: object) =>
    request<string>(path, { query: query as Query | undefined, responseType: 'text' });
  return {
    customersCsv: (query) => csv('/admin/customers/export', query),
    appointmentsCsv: (query) => csv('/admin/appointments/export', query),
    analyticsCsv: (query) => csv('/admin/analytics/export', query),
    auditLogCsv: (query) => csv('/admin/audit-log/export', query),
    productImportTemplate: () => csv('/admin/products/import/template'),
    importProducts: (file, options) => {
      const form = new FormData();
      form.append('file', file, 'products.csv');
      return request<ProductImportReport>('/admin/products/import', {
        method: 'POST',
        form,
        query: { dryRun: options?.dryRun ?? true },
      });
    },
  };
}
