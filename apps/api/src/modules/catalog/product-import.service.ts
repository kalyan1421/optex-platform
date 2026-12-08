import { BadRequestException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { csvDocument, parseCsv } from '../../common/csv';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import type { AuthUser } from '../../auth/auth-user';
import {
  IMPORT_COLUMNS,
  importIsClean,
  importKeys,
  validateProductImport,
  type ImportLookups,
  type ImportReport,
} from './product-import';

/** Keys per `.in()` lookup, so the echoed query string stays small (see products.service). */
const LOOKUP_CHUNK = 50;

export interface ProductImportResult extends ImportReport {
  dryRun: boolean;
  committed: boolean;
  /** Set after a commit: what the database actually did. */
  result?: { created: number; updated: number; stockUnits: number };
}

/**
 * SPEC-12 B — product CSV import. `POST /admin/products/import?dryRun=true`
 * validates and reports; `dryRun=false` re-validates the same way and, only if
 * every row is clean, commits all rows in one transaction through the
 * `import_products` RPC (migration 0099), upserting by sku.
 */
@Injectable()
export class ProductImportService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  async import(
    file: { buffer?: Buffer } | undefined,
    dryRun: boolean,
    actor: AuthUser,
  ): Promise<ProductImportResult> {
    if (!file?.buffer?.length) throw new BadRequestException('No CSV file provided');
    const text = file.buffer.toString('utf8');
    if (text.includes('\u0000')) throw new BadRequestException('That file is not a CSV text file.');

    let table: string[][];
    try {
      table = parseCsv(text);
    } catch {
      throw new BadRequestException('The CSV could not be read: a quoted value is never closed.');
    }

    const lookups = await this.loadLookups(table);
    const { report, rows } = validateProductImport(table, lookups);

    if (dryRun) return { ...report, dryRun: true, committed: false };

    if (!importIsClean(report)) {
      // All-or-nothing: one bad row means nothing is written. The global
      // exception filter keeps only message and code, so the per-row detail
      // comes from a dry run.
      throw new UnprocessableEntityException({
        code: 'IMPORT_HAS_ERRORS',
        message: `The file has errors (${report.fileErrors.length + report.errors.length}); nothing was imported. Run a dry run to see them.`,
      });
    }

    const { data, error } = await this.supabase.client.rpc('import_products', {
      p_rows: rows,
      p_actor_id: actor.id,
      p_actor_role: actor.role ?? 'unknown',
    });
    if (error) throw toHttpException(error);

    const out = data as {
      created: number;
      updated: number;
      stockUnits: number;
      products: { sku: string; id: string }[];
    };
    await this.auditLog.record({
      actor,
      action: 'products.import',
      resourceType: 'products',
      metadata: {
        created: out.created,
        updated: out.updated,
        stockUnits: out.stockUnits,
        rows: rows.length,
        skus: out.products.slice(0, 200).map((p) => p.sku),
      },
    });

    return {
      ...report,
      dryRun: false,
      committed: true,
      result: { created: out.created, updated: out.updated, stockUnits: out.stockUnits },
    };
  }

  /** Header-only template: the base columns plus one stock column per active branch. */
  async template(): Promise<string> {
    const { data, error } = await this.supabase.client
      .from('branches')
      .select('slug')
      .eq('is_active', true)
      .order('slug');
    if (error) throw toHttpException(error);
    const stock = ((data ?? []) as { slug: string }[]).map((b) => `stock_${b.slug}`);
    return csvDocument([...IMPORT_COLUMNS, ...stock], []);
  }

  private async loadLookups(table: string[][]): Promise<ImportLookups> {
    const { skus, slugs } = importKeys(table);
    const db = this.supabase.client;

    const [categories, branches] = await Promise.all([
      db.from('categories').select('id, slug, name'),
      db.from('branches').select('id, slug').eq('is_active', true),
    ]);
    if (categories.error) throw toHttpException(categories.error);
    if (branches.error) throw toHttpException(branches.error);

    const lookups: ImportLookups = {
      categories: new Map(),
      branches: new Map(),
      existingBySku: new Map(),
      slugOwners: new Map(),
    };
    for (const c of (categories.data ?? []) as { id: string; slug: string; name: string }[]) {
      lookups.categories.set(c.slug.toLowerCase(), c.id);
      if (!lookups.categories.has(c.name.toLowerCase())) {
        lookups.categories.set(c.name.toLowerCase(), c.id);
      }
    }
    for (const b of (branches.data ?? []) as { id: string; slug: string }[]) {
      lookups.branches.set(b.slug, b.id);
    }

    for (let i = 0; i < skus.length; i += LOOKUP_CHUNK) {
      const { data, error } = await db
        .from('products')
        .select('id, sku, slug')
        .in('sku', skus.slice(i, i + LOOKUP_CHUNK));
      if (error) throw toHttpException(error);
      for (const p of (data ?? []) as { id: string; sku: string; slug: string }[]) {
        lookups.existingBySku.set(p.sku, { id: p.id, slug: p.slug });
        lookups.slugOwners.set(p.slug, p.sku);
      }
    }
    for (let i = 0; i < slugs.length; i += LOOKUP_CHUNK) {
      const { data, error } = await db
        .from('products')
        .select('sku, slug')
        .in('slug', slugs.slice(i, i + LOOKUP_CHUNK));
      if (error) throw toHttpException(error);
      for (const p of (data ?? []) as { sku: string; slug: string }[]) {
        lookups.slugOwners.set(p.slug, p.sku);
      }
    }
    return lookups;
  }
}
