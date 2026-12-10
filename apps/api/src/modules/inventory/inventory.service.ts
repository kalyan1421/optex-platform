import { Injectable, InternalServerErrorException } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { sanitizeSearchTerm } from '../../common/search-term';
import { SupabaseService } from '../../supabase/supabase.service';
import {
  INVENTORY_DEFAULT_LIMIT,
  INVENTORY_MAX_LIMIT,
  type InventoryBranchDto,
  type InventoryItemDto,
  type InventoryListQueryDto,
  type InventoryProductDto,
  type InventoryReconciliationItemDto,
  type InventoryReconciliationResponseDto,
  type InventoryResponseDto,
} from './dto/inventory.dto';

/** Columns selected from `products` for a grid page, with the category joined. */
const PRODUCT_COLUMNS = 'id, name, sku, category:categories(name)';

/**
 * PostgREST's default `max-rows` on hosted Supabase. A single response never
 * carries more rows than this, so every query below is sized to stay under it
 * rather than silently losing the tail.
 */
const MAX_ROWS = 1000;

/** Ids per `.in()` filter, keeping the request URL well inside gateway limits. */
const IN_CHUNK = 150;

/** Shape Supabase returns for a product with its embedded category. */
type RawProductRow = {
  id: string;
  name: string;
  sku: string;
  category: { name: string } | { name: string }[] | null;
};

type QueryResult<T> = { data: T[] | null; error: unknown; count?: number | null };

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/**
 * PostgREST returns an embedded to-one join as either an object or a
 * single-element array depending on how it infers the relationship, so
 * normalise both shapes before exposing a flat `category_name`.
 */
function toProduct(row: RawProductRow): InventoryProductDto {
  const category = Array.isArray(row.category) ? (row.category[0] ?? null) : row.category;
  return { id: row.id, name: row.name, sku: row.sku, category_name: category?.name ?? null };
}

function byName(a: InventoryProductDto, b: InventoryProductDto): number {
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

/**
 * INVENTORY domain logic (admin-facing) — the read side of the R2 ledger.
 *
 * Uses the service-role client, so RLS is bypassed; access is gated at the
 * controller by `@RequirePermission('inventory.read')`. `stock` is a
 * denormalized cache maintained by every ledger-writing path (GRN, transfer,
 * adjustment, count, checkout, cancellation) — see migration 0026. There is
 * no longer a write method here: every stock correction goes through a GRN,
 * transfer, adjustment, or count (`GrnService`, `TransfersService`,
 * `AdjustmentsService`, `StockCountsService`), each of which requires a
 * reason and writes to `stock_ledger`. The old `PATCH /admin/inventory`
 * (`setStock`) is removed for exactly that reason — it let stock change with
 * no reason and no ledger trail.
 */
@Injectable()
export class InventoryService {
  constructor(private readonly supabase: SupabaseService) {}

  /**
   * One page of the stock grid: the active branches (the grid's columns), a
   * page of products (its rows) and the `inventory` rows joining the two.
   *
   * Paged by PRODUCT, not by `inventory` row, because a grid row is a product
   * across every branch. The products are fetched first with an exact count,
   * then stock for just those ids and branches. Before this the endpoint
   * returned every `inventory` row for every product — inactive ones and
   * retired branches included — which hosted PostgREST cuts off at 1000 rows,
   * so with 28 branches the grid silently stopped at about 36 products.
   *
   * Only active products (unless `includeInactive`) and active branches.
   *
   * R1 1b (branch scoping): a branch-scoped caller (Branch Manager,
   * `user.branchId` set) gets both halves scoped to just that branch — one
   * column, their own stock — and `lowStockOnly` looks only at that branch.
   * Inventory Manager and Super Admin are NOT branch-scoped
   * (`roles.is_branch_scoped = false`), so they keep the cross-branch view.
   * There is no client-supplied branch filter to guard against here.
   */
  async listForAdmin(
    user: AuthUser,
    query: InventoryListQueryDto = {},
  ): Promise<InventoryResponseDto> {
    const page = Number.isInteger(query.page) && query.page! >= 1 ? query.page! : 1;
    const limit =
      Number.isInteger(query.limit) && query.limit! >= 1
        ? Math.min(query.limit!, INVENTORY_MAX_LIMIT)
        : INVENTORY_DEFAULT_LIMIT;
    const term = sanitizeSearchTerm(query.search);

    let branchesQuery = this.supabase.client
      .from('branches')
      .select('id, name')
      .eq('is_active', true)
      .order('name', { ascending: true });
    if (user.branchId) {
      branchesQuery = branchesQuery.eq('id', user.branchId);
    }

    const [branchesRes, productPage] = await Promise.all([
      branchesQuery as unknown as Promise<QueryResult<InventoryBranchDto>>,
      query.lowStockOnly
        ? this.lowStockProductPage(user, query, term, page, limit)
        : this.productPage(query, term, page, limit),
    ]);
    if (branchesRes.error) {
      throw new InternalServerErrorException('Failed to load inventory');
    }

    const branches = branchesRes.data ?? [];
    const { products, total } = productPage;
    const items = await this.stockRows(
      products,
      branches.map((b) => b.id),
    );

    return { branches, products, items, total, page, limit };
  }

  /** A page of products (name order) with an exact total. */
  private async productPage(
    query: InventoryListQueryDto,
    term: string,
    page: number,
    limit: number,
  ): Promise<{ products: InventoryProductDto[]; total: number }> {
    const filtered = (columns: string, head: boolean) => {
      let q = this.supabase.client.from('products').select(columns, { count: 'exact', head });
      if (!query.includeInactive) q = q.eq('is_active', true);
      if (query.categoryId) q = q.eq('category_id', query.categoryId);
      if (term) q = q.or(`name.ilike.*${term}*,sku.ilike.*${term}*`);
      return q;
    };
    const from = (page - 1) * limit;
    const res = (await filtered(PRODUCT_COLUMNS, false)
      .order('name', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + limit - 1)) as unknown as QueryResult<RawProductRow>;

    if (res.error) {
      // A page past the end: PostgREST answers 416 / PGRST103 rather than an
      // empty list. Return an empty page with the real total so the pager can
      // step back, instead of a 500.
      if ((res.error as { code?: string }).code === 'PGRST103') {
        const countRes = (await filtered('id', true)) as unknown as QueryResult<never>;
        if (countRes.error) {
          throw new InternalServerErrorException('Failed to load inventory');
        }
        return { products: [], total: countRes.count ?? 0 };
      }
      throw new InternalServerErrorException('Failed to load inventory');
    }
    return { products: (res.data ?? []).map(toProduct), total: res.count ?? 0 };
  }

  /**
   * `lowStockOnly`: the products with at least one low row, from the
   * `inventory_low_stock` view (0073), which already applies the three-level
   * reorder point and excludes inactive products and branches — so
   * `includeInactive` has no effect here. The low set is small by nature, so
   * it is collected in full (in 1000-row pages), then filtered and paged in
   * memory.
   */
  private async lowStockProductPage(
    user: AuthUser,
    query: InventoryListQueryDto,
    term: string,
    page: number,
    limit: number,
  ): Promise<{ products: InventoryProductDto[]; total: number }> {
    const ids = new Set<string>();
    for (let offset = 0; offset < MAX_ROWS * 50; offset += MAX_ROWS) {
      let q = this.supabase.client
        .from('inventory_low_stock')
        .select('product_id')
        .eq('is_low', true);
      if (user.branchId) q = q.eq('branch_id', user.branchId);
      if (term) q = q.or(`product_name.ilike.*${term}*,sku.ilike.*${term}*`);
      const res = (await q
        .order('product_id', { ascending: true })
        .order('branch_id', { ascending: true })
        .range(offset, offset + MAX_ROWS - 1)) as unknown as QueryResult<{ product_id: string }>;
      if (res.error) {
        throw new InternalServerErrorException('Failed to load inventory');
      }
      const rows = res.data ?? [];
      rows.forEach((r) => ids.add(r.product_id));
      if (rows.length < MAX_ROWS) break;
    }

    const batches = await Promise.all(
      chunk([...ids], IN_CHUNK).map((batch) => {
        let q = this.supabase.client.from('products').select(PRODUCT_COLUMNS).in('id', batch);
        if (query.categoryId) q = q.eq('category_id', query.categoryId);
        return q as unknown as Promise<QueryResult<RawProductRow>>;
      }),
    );
    const all: InventoryProductDto[] = [];
    for (const res of batches) {
      if (res.error) {
        throw new InternalServerErrorException('Failed to load inventory');
      }
      all.push(...(res.data ?? []).map(toProduct));
    }
    all.sort(byName);
    const from = (page - 1) * limit;
    return { products: all.slice(from, from + limit), total: all.length };
  }

  /**
   * `inventory` rows for these products at these branches. Batched so that no
   * single response can exceed PostgREST's row cap: each batch holds at most
   * `MAX_ROWS / branches` products, since a product has at most one row per
   * branch.
   */
  private async stockRows(
    products: InventoryProductDto[],
    branchIds: string[],
  ): Promise<InventoryItemDto[]> {
    if (products.length === 0 || branchIds.length === 0) return [];
    const productById = new Map(products.map((p) => [p.id, p]));
    const perBatch = Math.max(1, Math.min(IN_CHUNK, Math.floor(MAX_ROWS / branchIds.length)));

    const batches = await Promise.all(
      chunk(
        products.map((p) => p.id),
        perBatch,
      ).map(
        (ids) =>
          this.supabase.client
            .from('inventory')
            .select('product_id, branch_id, stock')
            .in('product_id', ids)
            .in('branch_id', branchIds)
            .limit(MAX_ROWS) as unknown as Promise<
            QueryResult<{ product_id: string; branch_id: string; stock: number }>
          >,
      ),
    );

    const items: InventoryItemDto[] = [];
    for (const res of batches) {
      if (res.error) {
        throw new InternalServerErrorException('Failed to load inventory');
      }
      for (const row of res.data ?? []) {
        const product = productById.get(row.product_id);
        if (!product) continue;
        items.push({
          product_id: row.product_id,
          branch_id: row.branch_id,
          stock: row.stock,
          product,
        });
      }
    }
    return items;
  }

  /**
   * Compares the `inventory.stock` cache to the serial-backed projection.
   * Branch-scoped users can only reconcile their own branch; cross-branch
   * roles receive the full report. This is deliberately a database RPC so the
   * aggregate never needs to pull every serial into NestJS memory.
   */
  async reconciliation(user: AuthUser): Promise<InventoryReconciliationResponseDto> {
    // The function returns one row per product per branch: more than
    // PostgREST's row cap once the catalogue passes ~35 frames over 28
    // branches. Rows past the cap used to be dropped, so the report could say
    // `reconciled: true` over a divergence it never read. Only differing rows
    // come back now (normally none), read a page at a time in key order, and
    // `checked` counts every comparison made.
    const args = { p_branch_id: user.branchId ?? null };
    // The report has exactly one row per `inventory` row in scope (it inner
    // joins products and branches, which the foreign keys guarantee), so
    // `checked` is that row count. Counting the table directly saves running
    // the whole report a second time just to count it, which pushed the
    // request past five seconds on CI's runners.
    let counted = this.supabase.client
      .from('inventory')
      .select('product_id', { count: 'exact', head: true });
    if (user.branchId) counted = counted.eq('branch_id', user.branchId);
    const items: InventoryReconciliationItemDto[] = [];
    for (let offset = 0; offset < MAX_ROWS * 1000; offset += MAX_ROWS) {
      const { data, error } = await this.supabase.client
        .rpc('inventory_reconciliation_report', args)
        .neq('difference', 0)
        .order('branch_name', { ascending: true })
        .order('product_name', { ascending: true })
        .order('branch_id', { ascending: true })
        .order('product_id', { ascending: true })
        .range(offset, offset + MAX_ROWS - 1);
      if (error) {
        throw new InternalServerErrorException('Failed to reconcile inventory');
      }
      const page = (data ?? []) as InventoryReconciliationItemDto[];
      items.push(...page);
      if (page.length < MAX_ROWS) break;
    }
    const { count, error } = await counted;
    if (error) {
      throw new InternalServerErrorException('Failed to reconcile inventory');
    }
    return { items, checked: count ?? 0, reconciled: items.length === 0 };
  }
}
