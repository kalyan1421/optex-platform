import { unguardCsvCell } from '../../common/csv';

/**
 * SPEC-12 B — product CSV import, the pure part: header mapping and per-row
 * validation. No I/O here; `ProductImportService` loads the lookups (categories,
 * branches, existing SKUs and slugs) and calls {@link validateProductImport}.
 *
 * Columns: sku, name, slug, category, gender, shape, material, colour,
 * price_kes, active, plus optional `stock_<branch-slug>` columns.
 *
 * Upsert by sku. For a NEW product name, category and price are required and
 * a blank slug is derived from the name. For an EXISTING product a blank cell
 * means "leave unchanged", so a price-only file (sku, price_kes) is valid.
 * Stock columns are opening stock for new products only (migration 0099);
 * on an existing product they are ignored with a warning.
 */

export const IMPORT_MAX_ROWS = 5000;
export const IMPORT_MAX_STOCK_PER_CELL = 1000;
export const IMPORT_MAX_PRICE_KES = 10_000_000;
export const PRODUCT_GENDERS = ['men', 'women', 'unisex', 'kids'] as const;

/** Base columns, in template order. */
export const IMPORT_COLUMNS = [
  'sku',
  'name',
  'slug',
  'category',
  'gender',
  'shape',
  'material',
  'colour',
  'price_kes',
  'active',
] as const;
type ImportColumn = (typeof IMPORT_COLUMNS)[number];

const HEADER_ALIASES: Record<string, ImportColumn> = {
  color: 'colour',
  price: 'price_kes',
  is_active: 'active',
  frame_shape: 'shape',
  frame_material: 'material',
  category_slug: 'category',
};

const STOCK_PREFIX = 'stock_';
const SKU_RE = /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,63}$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TEXT_MAX = 80;

export interface ImportLookups {
  /** Category slug AND lower-cased name → id. */
  categories: Map<string, string>;
  /** Active branch slug → id. */
  branches: Map<string, string>;
  /** Existing products by sku. */
  existingBySku: Map<string, { id: string; slug: string }>;
  /** Existing slug → owning sku. */
  slugOwners: Map<string, string>;
}

/** What the commit RPC receives per row. Absent keys mean "leave unchanged". */
export interface ImportRowPayload {
  sku: string;
  name?: string;
  slug?: string;
  category_id?: string;
  gender?: string | null;
  frame_shape?: string | null;
  frame_material?: string | null;
  colour?: string | null;
  price_kes?: number;
  is_active?: boolean;
  stock?: { branch_id: string; qty: number }[];
}

export interface ImportRowIssue {
  /** Line number in the file (the header is line 1). */
  row: number;
  sku: string | null;
  messages: string[];
}

export interface ImportReport {
  summary: {
    totalRows: number;
    validRows: number;
    invalidRows: number;
    toCreate: number;
    toUpdate: number;
    stockUnits: number;
  };
  /** Problems with the file as a whole (missing columns, unknown branch). */
  fileErrors: string[];
  errors: ImportRowIssue[];
  warnings: ImportRowIssue[];
}

export interface ImportValidation {
  report: ImportReport;
  /** Clean payloads, in file order. Only meaningful when the report has no errors. */
  rows: ImportRowPayload[];
}

/** Lower-case, trim, spaces/dashes to underscores; then aliases. */
export function normalizeHeader(raw: string): string {
  const h = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (h.startsWith(STOCK_PREFIX)) return h;
  return HEADER_ALIASES[h] ?? h;
}

/** URL slug from a product name: "Aviator — Gold/Green" → "aviator-gold-green". */
export function slugify(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 160)
    .replace(/-+$/g, '');
}

export function parseBoolean(raw: string): boolean | null {
  const v = raw.trim().toLowerCase();
  if (['true', 'yes', 'y', '1', 'active'].includes(v)) return true;
  if (['false', 'no', 'n', '0', 'inactive'].includes(v)) return false;
  return null;
}

/** "3,500" / "3500.00" / "KES 3,500" → 3500; null when not a valid amount. */
export function parsePrice(raw: string): number | null {
  const v = raw
    .trim()
    .replace(/^kes\s*/i, '')
    .replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) && n <= IMPORT_MAX_PRICE_KES ? n : null;
}

/**
 * Validates a parsed CSV table (first row = header) against the lookups and
 * returns a dry-run report plus the payload rows for the commit RPC.
 */
export function validateProductImport(table: string[][], lookups: ImportLookups): ImportValidation {
  const report: ImportReport = {
    summary: {
      totalRows: 0,
      validRows: 0,
      invalidRows: 0,
      toCreate: 0,
      toUpdate: 0,
      stockUnits: 0,
    },
    fileErrors: [],
    errors: [],
    warnings: [],
  };
  const rows: ImportRowPayload[] = [];

  if (table.length === 0) {
    report.fileErrors.push('The file is empty.');
    return { report, rows };
  }

  const headers = table[0].map(normalizeHeader);
  const index = new Map<string, number>();
  const stockColumns: { col: number; slug: string; branchId: string }[] = [];
  headers.forEach((h, col) => {
    if (!h) return;
    if (index.has(h)) {
      report.fileErrors.push(`Column "${table[0][col].trim()}" appears more than once.`);
      return;
    }
    index.set(h, col);
    if (h.startsWith(STOCK_PREFIX)) {
      const slug = h.slice(STOCK_PREFIX.length).replace(/_/g, '-');
      const branchId = lookups.branches.get(slug);
      if (!branchId)
        report.fileErrors.push(`Column "${table[0][col].trim()}": no active branch "${slug}".`);
      else stockColumns.push({ col, slug, branchId });
    } else if (!(IMPORT_COLUMNS as readonly string[]).includes(h)) {
      report.fileErrors.push(`Unknown column "${table[0][col].trim()}".`);
    }
  });
  if (!index.has('sku')) report.fileErrors.push('The "sku" column is required.');

  const dataRows = table.slice(1);
  report.summary.totalRows = dataRows.length;
  if (dataRows.length === 0) report.fileErrors.push('The file has a header but no product rows.');
  if (dataRows.length > IMPORT_MAX_ROWS) {
    report.fileErrors.push(
      `At most ${IMPORT_MAX_ROWS} rows per file (this one has ${dataRows.length}).`,
    );
  }
  if (report.fileErrors.length) {
    report.summary.invalidRows = dataRows.length;
    return { report, rows };
  }

  const cell = (r: string[], column: ImportColumn): string => {
    const col = index.get(column);
    return col === undefined ? '' : unguardCsvCell((r[col] ?? '').trim());
  };

  const seenSku = new Map<string, number>();
  const seenSlug = new Map<string, number>();

  dataRows.forEach((r, i) => {
    const line = i + 2;
    const errors: string[] = [];
    const warnings: string[] = [];
    const sku = cell(r, 'sku');
    const payload: ImportRowPayload = { sku };

    if (!sku) errors.push('sku is required.');
    else if (!SKU_RE.test(sku)) {
      errors.push('sku may use letters, digits, ".", "-", "_" and "/" only (max 64).');
    } else if (seenSku.has(sku.toUpperCase())) {
      errors.push(`sku "${sku}" is already on line ${seenSku.get(sku.toUpperCase())}.`);
    }
    if (sku) seenSku.set(sku.toUpperCase(), seenSku.get(sku.toUpperCase()) ?? line);

    const existing = sku ? lookups.existingBySku.get(sku) : undefined;
    const isNew = !existing;

    // name
    const name = cell(r, 'name');
    if (name) {
      if (name.length > 200) errors.push('name is longer than 200 characters.');
      payload.name = name;
    } else if (isNew) errors.push('name is required for a new product.');

    // slug
    let slug = cell(r, 'slug').toLowerCase();
    if (!slug && isNew && name) slug = slugify(name);
    if (slug) {
      if (!SLUG_RE.test(slug) || slug.length > 160) {
        errors.push('slug may use lower-case letters, digits and single dashes only (max 160).');
      } else {
        const owner = lookups.slugOwners.get(slug);
        if (owner && owner !== sku) errors.push(`slug "${slug}" is already used by sku ${owner}.`);
        const earlier = seenSlug.get(slug);
        if (earlier) errors.push(`slug "${slug}" is already on line ${earlier}.`);
        else seenSlug.set(slug, line);
      }
      payload.slug = slug;
    } else if (isNew) errors.push('slug is required (or a name to derive it from).');

    // category
    const category = cell(r, 'category');
    if (category) {
      const id =
        lookups.categories.get(category.toLowerCase()) ?? lookups.categories.get(slugify(category));
      if (!id) errors.push(`category "${category}" does not exist.`);
      else payload.category_id = id;
    } else if (isNew) errors.push('category is required for a new product.');

    // gender
    const gender = cell(r, 'gender').toLowerCase();
    if (gender) {
      if (!(PRODUCT_GENDERS as readonly string[]).includes(gender)) {
        errors.push(`gender must be one of ${PRODUCT_GENDERS.join(', ')}.`);
      } else payload.gender = gender;
    }

    // free-text attributes
    for (const [column, key] of [
      ['shape', 'frame_shape'],
      ['material', 'frame_material'],
      ['colour', 'colour'],
    ] as const) {
      const v = cell(r, column);
      if (!v) continue;
      if (v.length > TEXT_MAX) errors.push(`${column} is longer than ${TEXT_MAX} characters.`);
      else payload[key] = v;
    }

    // price
    const priceRaw = cell(r, 'price_kes');
    if (priceRaw) {
      const price = parsePrice(priceRaw);
      if (price === null) {
        errors.push(
          `price_kes "${priceRaw}" is not a valid amount (0 to ${IMPORT_MAX_PRICE_KES}).`,
        );
      } else payload.price_kes = price;
    } else if (isNew) errors.push('price_kes is required for a new product.');

    // active
    const activeRaw = cell(r, 'active');
    if (activeRaw) {
      const active = parseBoolean(activeRaw);
      if (active === null) errors.push(`active "${activeRaw}" must be true or false.`);
      else payload.is_active = active;
    }

    // stock
    const stock: { branch_id: string; qty: number }[] = [];
    for (const sc of stockColumns) {
      const raw = unguardCsvCell((r[sc.col] ?? '').trim());
      if (!raw) continue;
      if (!/^\d+$/.test(raw) || Number(raw) > IMPORT_MAX_STOCK_PER_CELL) {
        errors.push(
          `stock_${sc.slug} "${raw}" must be a whole number from 0 to ${IMPORT_MAX_STOCK_PER_CELL}.`,
        );
        continue;
      }
      const qty = Number(raw);
      if (qty > 0) stock.push({ branch_id: sc.branchId, qty });
    }
    if (stock.length && !isNew) {
      warnings.push(
        'Stock columns are ignored for an existing product. Use Inventory to change its stock.',
      );
    } else if (stock.length) {
      payload.stock = stock;
    }

    if (errors.length) {
      report.errors.push({ row: line, sku: sku || null, messages: errors });
      report.summary.invalidRows += 1;
      return;
    }
    if (warnings.length) report.warnings.push({ row: line, sku, messages: warnings });
    report.summary.validRows += 1;
    if (isNew) report.summary.toCreate += 1;
    else report.summary.toUpdate += 1;
    report.summary.stockUnits += (payload.stock ?? []).reduce((s, x) => s + x.qty, 0);
    rows.push(payload);
  });

  return { report, rows };
}

/**
 * The SKUs and slugs a file mentions (explicit slug, else one derived from the
 * name), so the service can look up only those before validating.
 */
export function importKeys(table: string[][]): { skus: string[]; slugs: string[] } {
  if (table.length < 2) return { skus: [], slugs: [] };
  const headers = table[0].map(normalizeHeader);
  const col = (name: string) => headers.indexOf(name);
  const [skuCol, slugCol, nameCol] = [col('sku'), col('slug'), col('name')];
  const skus = new Set<string>();
  const slugs = new Set<string>();
  for (const r of table.slice(1, IMPORT_MAX_ROWS + 1)) {
    const sku = skuCol >= 0 ? unguardCsvCell((r[skuCol] ?? '').trim()) : '';
    if (sku) skus.add(sku);
    const slug = slugCol >= 0 ? (r[slugCol] ?? '').trim().toLowerCase() : '';
    const name = nameCol >= 0 ? unguardCsvCell((r[nameCol] ?? '').trim()) : '';
    if (slug) slugs.add(slug);
    else if (name) slugs.add(slugify(name));
  }
  return { skus: [...skus], slugs: [...slugs].filter(Boolean) };
}

/** True when the report allows a commit. */
export function importIsClean(report: ImportReport): boolean {
  return (
    report.fileErrors.length === 0 && report.errors.length === 0 && report.summary.validRows > 0
  );
}
