import { ValidationPipe } from '@nestjs/common';
import { SetReorderPointDto } from '../../src/modules/admin-ops/dto/low-stock.dto';
import {
  FALLBACK_DEFAULT_REORDER_POINT,
  buildAlertDigests,
  effectiveReorderPoint,
  isLowStock,
  parseDefaultReorderPoint,
  shortfall,
  type LowStockRow,
} from '../../src/modules/admin-ops/stock-threshold';

/** Wave 3 low-stock alerts — the same chain the `inventory_low_stock` view (0073) applies. */
describe('effectiveReorderPoint', () => {
  it('prefers the branch override, then the product default, then the global default', () => {
    expect(effectiveReorderPoint(2, 5, 4)).toEqual({ point: 2, source: 'branch' });
    expect(effectiveReorderPoint(null, 5, 4)).toEqual({ point: 5, source: 'product' });
    expect(effectiveReorderPoint(undefined, null, 7)).toEqual({ point: 7, source: 'default' });
  });

  it('treats 0 as a real value (alert only on stock-outs), not as unset', () => {
    expect(effectiveReorderPoint(0, 5, 4)).toEqual({ point: 0, source: 'branch' });
    expect(effectiveReorderPoint(null, 0, 4)).toEqual({ point: 0, source: 'product' });
  });

  it('ignores malformed values and falls back to the built-in default', () => {
    expect(effectiveReorderPoint(-1, 2.5, null)).toEqual({
      point: FALLBACK_DEFAULT_REORDER_POINT,
      source: 'default',
    });
  });
});

describe('isLowStock / shortfall', () => {
  it('flags stock at or below the reorder point', () => {
    expect(isLowStock(4, 4)).toBe(true);
    expect(isLowStock(3, 4)).toBe(true);
    expect(isLowStock(5, 4)).toBe(false);
    expect(isLowStock(0, 0)).toBe(true);
    expect(isLowStock(1, 0)).toBe(false);
  });

  it('never reports a negative shortfall', () => {
    expect(shortfall(1, 4)).toBe(3);
    expect(shortfall(9, 4)).toBe(0);
  });
});

describe('parseDefaultReorderPoint', () => {
  it('reads the app_settings jsonb value', () => {
    expect(parseDefaultReorderPoint(6)).toBe(6);
    expect(parseDefaultReorderPoint('6')).toBe(6);
    expect(parseDefaultReorderPoint(null)).toBe(FALLBACK_DEFAULT_REORDER_POINT);
    expect(parseDefaultReorderPoint('lots')).toBe(FALLBACK_DEFAULT_REORDER_POINT);
    expect(parseDefaultReorderPoint(-3)).toBe(FALLBACK_DEFAULT_REORDER_POINT);
  });
});

describe('buildAlertDigests', () => {
  const row = (branch: string, name: string): LowStockRow => ({
    product_id: `p-${name}`,
    branch_id: branch,
    product_name: name,
    sku: name.toUpperCase(),
    branch_name: branch,
    stock: 1,
    reorder_point: 4,
  });
  const rows = [row('b1', 'a'), row('b1', 'b'), row('b2', 'c')];

  it('gives unscoped recipients every row and branch recipients their own', () => {
    const out = buildAlertDigests(rows, [
      { email: 'hq@optex.test', branchId: null },
      { email: 'b2@optex.test', branchId: 'b2' },
    ]);
    expect(out.find((d) => d.email === 'hq@optex.test')?.rows).toHaveLength(3);
    expect(out.find((d) => d.email === 'b2@optex.test')?.rows.map((r) => r.product_name)).toEqual([
      'c',
    ]);
  });

  it('drops recipients with nothing to read and de-duplicates addresses (widest scope wins)', () => {
    const out = buildAlertDigests(rows, [
      { email: 'b3@optex.test', branchId: 'b3' },
      { email: 'Same@optex.test', branchId: 'b1' },
      { email: 'same@optex.test', branchId: null },
      { email: '  ', branchId: null },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual({ email: 'same@optex.test', rows });
  });
});

describe('SetReorderPointDto', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    transformOptions: { enableImplicitConversion: true },
  });
  const parse = (body: Record<string, unknown>) =>
    pipe.transform(body, { type: 'body', metatype: SetReorderPointDto });
  const productId = '6f1c1f1e-2b7a-4c55-9a2f-0d5d3a1b2c3d';

  it('accepts a point, a null (clear) and an optional branch', async () => {
    await expect(parse({ productId, reorderPoint: 3 })).resolves.toMatchObject({ reorderPoint: 3 });
    await expect(parse({ productId, reorderPoint: null })).resolves.toMatchObject({
      reorderPoint: null,
    });
    await expect(parse({ productId, branchId: productId, reorderPoint: 0 })).resolves.toBeTruthy();
  });

  it('rejects negative, fractional and missing values', async () => {
    await expect(parse({ productId, reorderPoint: -1 })).rejects.toThrow();
    await expect(parse({ productId, reorderPoint: 1.5 })).rejects.toThrow();
    await expect(parse({ productId })).rejects.toThrow();
    await expect(parse({ productId: 'x', reorderPoint: 1 })).rejects.toThrow();
  });
});
