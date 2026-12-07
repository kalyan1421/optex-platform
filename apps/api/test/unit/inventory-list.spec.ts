import { ValidationPipe } from '@nestjs/common';
import type { AuthUser } from '../../src/auth/auth-user';
import { InventoryListQueryDto } from '../../src/modules/inventory/dto/inventory.dto';
import { InventoryService } from '../../src/modules/inventory/inventory.service';
import type { SupabaseService } from '../../src/supabase/supabase.service';

/**
 * `GET /admin/inventory` pages by PRODUCT. Before, it returned every
 * `inventory` row (inactive products and retired branches included), which
 * hosted PostgREST truncates at 1000 rows — about 36 products at 28 branches.
 */

type Result = { data: unknown[] | null; error: unknown; count?: number | null };
type Call = [method: string, args: unknown[]];
type Issued = { table: string; calls: Call[] };

/** A thenable PostgREST builder that records its chain and resolves to `respond(chain)`. */
function builder(table: string, issued: Issued[], respond: (q: Issued) => Result): unknown {
  const entry: Issued = { table, calls: [] };
  issued.push(entry);
  const query: unknown = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'then') {
          return (resolve: (v: Result) => unknown, reject: (e: unknown) => unknown) =>
            Promise.resolve()
              .then(() => respond(entry))
              .then(resolve, reject);
        }
        return (...args: unknown[]) => {
          entry.calls.push([String(prop), args]);
          return query;
        };
      },
    },
  );
  return query;
}

const arg = (q: Issued, method: string): unknown[][] =>
  q.calls.filter(([m]) => m === method).map(([, a]) => a);

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const branch = (n: number) => ({
  id: uuid(1000 + n),
  name: `Branch ${String(n).padStart(2, '0')}`,
});
const product = (n: number) => ({
  id: uuid(n),
  name: `Frame ${String(n).padStart(3, '0')}`,
  sku: `SKU-${n}`,
  category: [{ name: 'Frames' }],
});

interface Fixture {
  branches: { id: string; name: string }[];
  products: ReturnType<typeof product>[];
  productCount?: number;
  lowRows?: { product_id: string; branch_id: string }[];
}

function harness(fx: Fixture) {
  const issued: Issued[] = [];
  const respond = (q: Issued): Result => {
    switch (q.table) {
      case 'branches': {
        const scoped = arg(q, 'eq').find(([col]) => col === 'id');
        const data = scoped ? fx.branches.filter((b) => b.id === scoped[1]) : fx.branches;
        return { data, error: null };
      }
      case 'products': {
        const ins = arg(q, 'in')[0];
        if (ins) {
          const ids = ins[1] as string[];
          return { data: fx.products.filter((p) => ids.includes(p.id)), error: null };
        }
        const count = fx.productCount ?? fx.products.length;
        const opts = arg(q, 'select')[0][1] as { head?: boolean } | undefined;
        if (opts?.head) return { data: null, error: null, count };
        const [from, to] = arg(q, 'range')[0] as [number, number];
        // PostgREST answers an offset past the end with 416 / PGRST103.
        if (from > 0 && from >= count) {
          return {
            data: null,
            error: { code: 'PGRST103', message: 'Requested range not satisfiable' },
          };
        }
        return { data: fx.products.slice(from, to + 1), error: null, count };
      }
      case 'inventory': {
        const ins = arg(q, 'in');
        const productIds = ins.find(([c]) => c === 'product_id')![1] as string[];
        const branchIds = ins.find(([c]) => c === 'branch_id')![1] as string[];
        const data = productIds.flatMap((pid) =>
          branchIds.map((bid) => ({ product_id: pid, branch_id: bid, stock: 3 })),
        );
        return { data, error: null };
      }
      case 'inventory_low_stock': {
        const scoped = arg(q, 'eq').find(([col]) => col === 'branch_id');
        const rows = (fx.lowRows ?? []).filter((r) => !scoped || r.branch_id === scoped[1]);
        const [from, to] = arg(q, 'range')[0] as [number, number];
        return { data: rows.slice(from, to + 1), error: null };
      }
      default:
        throw new Error(`unexpected table ${q.table}`);
    }
  };
  const supabase = {
    client: { from: (table: string) => builder(table, issued, respond) },
  } as unknown as SupabaseService;
  return { service: new InventoryService(supabase), issued };
}

const unscoped: AuthUser = { id: 'u1', role: 'super_admin' };
const fiveBranches = [1, 2, 3, 4, 5].map(branch);

describe('InventoryService.listForAdmin', () => {
  it('returns one page of active products with an exact count, and stock for just those', async () => {
    const products = Array.from({ length: 120 }, (_, i) => product(i + 1));
    const { service, issued } = harness({ branches: fiveBranches, products });

    const res = await service.listForAdmin(unscoped, {});

    const productQuery = issued.find((q) => q.table === 'products')!;
    expect(arg(productQuery, 'select')[0]).toEqual([
      expect.stringContaining('category:categories(name)'),
      expect.objectContaining({ count: 'exact' }),
    ]);
    expect(arg(productQuery, 'eq')).toContainEqual(['is_active', true]);
    expect(arg(productQuery, 'range')[0]).toEqual([0, 49]);
    expect(arg(issued.find((q) => q.table === 'branches')!, 'eq')).toContainEqual([
      'is_active',
      true,
    ]);

    expect(res).toMatchObject({ page: 1, limit: 50, total: 120 });
    expect(res.branches).toHaveLength(5);
    expect(res.products).toHaveLength(50);
    expect(res.items).toHaveLength(250);
    expect(res.items[0]).toEqual({
      product_id: uuid(1),
      branch_id: fiveBranches[0].id,
      stock: 3,
      product: { id: uuid(1), name: 'Frame 001', sku: 'SKU-1', category_name: 'Frames' },
    });
    // Stock is fetched for the page's products at the active branches only.
    const stockIds = issued
      .filter((q) => q.table === 'inventory')
      .flatMap((q) => arg(q, 'in').find(([c]) => c === 'product_id')![1] as string[]);
    expect(new Set(stockIds)).toEqual(new Set(products.slice(0, 50).map((p) => p.id)));
  });

  it('applies page, limit, search, category and includeInactive', async () => {
    const { service, issued } = harness({
      branches: fiveBranches,
      products: Array.from({ length: 30 }, (_, i) => product(i + 1)),
    });

    await service.listForAdmin(unscoped, {
      page: 3,
      limit: 20,
      search: 'ray,is_active.eq.false',
      categoryId: uuid(77),
      includeInactive: true,
    });

    const q = issued.find((x) => x.table === 'products')!;
    expect(arg(q, 'range')[0]).toEqual([40, 59]);
    expect(arg(q, 'eq')).not.toContainEqual(['is_active', true]);
    expect(arg(q, 'eq')).toContainEqual(['category_id', uuid(77)]);
    // The comma cannot open a second OR clause.
    expect(arg(q, 'or')[0][0]).toBe(
      'name.ilike.*ray is_active.eq.false*,sku.ilike.*ray is_active.eq.false*',
    );
  });

  it('answers a page past the end with an empty page and the real total, not a 500', async () => {
    const { service } = harness({
      branches: fiveBranches,
      products: Array.from({ length: 30 }, (_, i) => product(i + 1)),
    });
    const res = await service.listForAdmin(unscoped, { page: 9, limit: 20 });
    expect(res).toMatchObject({ products: [], items: [], total: 30, page: 9 });
  });

  it('clamps an unvalidated limit to 200', async () => {
    const { service } = harness({ branches: fiveBranches, products: [] });
    const res = await service.listForAdmin(unscoped, { limit: 5000 });
    expect(res.limit).toBe(200);
  });

  it('keeps every stock query under the 1000-row cap with 28 branches', async () => {
    const branches = Array.from({ length: 28 }, (_, i) => branch(i + 1));
    const products = Array.from({ length: 200 }, (_, i) => product(i + 1));
    const { service, issued } = harness({ branches, products });

    const res = await service.listForAdmin(unscoped, { limit: 200 });

    const stockQueries = issued.filter((q) => q.table === 'inventory');
    for (const q of stockQueries) {
      const ids = arg(q, 'in').find(([c]) => c === 'product_id')![1] as string[];
      expect(ids.length * 28).toBeLessThanOrEqual(1000);
    }
    expect(res.products).toHaveLength(200);
    expect(res.items).toHaveLength(200 * 28);
  });

  it("scopes a branch-scoped caller to their own branch's column and stock", async () => {
    const own = fiveBranches[2];
    const { service, issued } = harness({
      branches: fiveBranches,
      products: [product(1), product(2)],
    });

    const res = await service.listForAdmin({ id: 'u2', role: 'branch_manager', branchId: own.id });

    expect(arg(issued.find((q) => q.table === 'branches')!, 'eq')).toContainEqual(['id', own.id]);
    expect(res.branches).toEqual([own]);
    for (const q of issued.filter((x) => x.table === 'inventory')) {
      expect(arg(q, 'in')).toContainEqual(['branch_id', [own.id]]);
    }
    expect(res.items.every((i) => i.branch_id === own.id)).toBe(true);
  });

  it('returns no stock rows when the caller has no active branch', async () => {
    const { service, issued } = harness({ branches: fiveBranches, products: [product(1)] });
    const res = await service.listForAdmin({ id: 'u3', branchId: uuid(9999) });
    expect(res.branches).toEqual([]);
    expect(res.items).toEqual([]);
    expect(issued.some((q) => q.table === 'inventory')).toBe(false);
  });

  it('lowStockOnly pages the products with a low row, in name order, within scope', async () => {
    const products = [product(5), product(1), product(3), product(2)];
    const lowRows = [
      { product_id: uuid(5), branch_id: fiveBranches[0].id },
      { product_id: uuid(5), branch_id: fiveBranches[1].id },
      { product_id: uuid(3), branch_id: fiveBranches[0].id },
      { product_id: uuid(1), branch_id: fiveBranches[1].id },
    ];
    const { service, issued } = harness({ branches: fiveBranches, products, lowRows });

    const all = await service.listForAdmin(unscoped, { lowStockOnly: true, limit: 2 });
    expect(all.total).toBe(3);
    expect(all.products.map((p) => p.id)).toEqual([uuid(1), uuid(3)]);

    const page2 = await service.listForAdmin(unscoped, { lowStockOnly: true, limit: 2, page: 2 });
    expect(page2.products.map((p) => p.id)).toEqual([uuid(5)]);

    const scoped = await service.listForAdmin(
      { id: 'u2', branchId: fiveBranches[1].id },
      { lowStockOnly: true },
    );
    expect(scoped.products.map((p) => p.id)).toEqual([uuid(1), uuid(5)]);
    const view = issued.filter((q) => q.table === 'inventory_low_stock').pop()!;
    expect(arg(view, 'eq')).toContainEqual(['branch_id', fiveBranches[1].id]);
    expect(arg(view, 'eq')).toContainEqual(['is_low', true]);
  });
});

describe('InventoryListQueryDto', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    transformOptions: { enableImplicitConversion: true },
  });
  const parse = (q: Record<string, unknown>) =>
    pipe.transform(q, {
      type: 'query',
      metatype: InventoryListQueryDto,
    }) as Promise<InventoryListQueryDto>;

  it('defaults to page 1 of 50 and coerces strings', async () => {
    expect(await parse({})).toMatchObject({ page: 1, limit: 50 });
    expect(
      await parse({ page: '2', limit: '200', lowStockOnly: 'true', includeInactive: 'false' }),
    ).toMatchObject({ page: 2, limit: 200, lowStockOnly: true, includeInactive: false });
  });

  it('rejects out-of-range or unknown params', async () => {
    for (const q of [
      { limit: '201' },
      { limit: '0' },
      { page: '0' },
      { categoryId: 'nope' },
      { search: 'x'.repeat(101) },
      { lowStockOnly: 'maybe' },
      { pageSize: '20' },
    ]) {
      await expect(parse(q)).rejects.toThrow();
    }
  });
});
