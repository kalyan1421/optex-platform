import { ValidationPipe } from '@nestjs/common';
import { pageRange, paginated, resolveSort } from '../../src/common/pagination';
import { AdminAppointmentQueryDto } from '../../src/modules/appointments/dto/admin-appointment-query.dto';
import { AdminCustomersQueryDto } from '../../src/modules/customers/dto/admin-customers-query.dto';
import { LowStockQueryDto } from '../../src/modules/admin-ops/dto/low-stock.dto';
import { PrescriptionQueryDto } from '../../src/modules/prescriptions/dto/prescription-query.dto';
import { AdminPromoCodesQueryDto } from '../../src/modules/promotions/dto/admin-promo-codes-query.dto';
import { AdminReviewsQueryDto } from '../../src/modules/reviews/dto/admin-reviews-query.dto';

/**
 * Wave 3 admin-ops: server-side pagination replaced the 500-row caps on the
 * admin lists. These run the query DTOs through the same ValidationPipe
 * options as `main.ts` (query strings arrive as strings).
 */
const pipe = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
  transformOptions: { enableImplicitConversion: true },
});

async function parse<T>(metatype: new () => T, query: Record<string, unknown>): Promise<T> {
  return pipe.transform(query, { type: 'query', metatype }) as Promise<T>;
}

async function rejects(metatype: new () => unknown, query: Record<string, unknown>) {
  await expect(pipe.transform(query, { type: 'query', metatype })).rejects.toThrow();
}

describe('admin list query DTOs', () => {
  const dtos = [
    AdminCustomersQueryDto,
    AdminAppointmentQueryDto,
    AdminReviewsQueryDto,
    PrescriptionQueryDto,
    AdminPromoCodesQueryDto,
    LowStockQueryDto,
  ];

  it.each(dtos.map((d) => [d.name, d]))('%s defaults page 1 / size 20', async (_n, dto) => {
    const q = (await parse(dto as new () => { page: number; pageSize: number }, {})) as {
      page: number;
      pageSize: number;
    };
    expect(q.page).toBe(1);
    expect(q.pageSize).toBe(20);
  });

  it.each(dtos.map((d) => [d.name, d]))('%s coerces string page params', async (_n, dto) => {
    const q = (await parse(dto as new () => unknown, { page: '3', pageSize: '50' })) as {
      page: number;
      pageSize: number;
    };
    expect(q.page).toBe(3);
    expect(q.pageSize).toBe(50);
  });

  it.each(dtos.map((d) => [d.name, d]))('%s rejects out-of-range paging', async (_n, dto) => {
    await rejects(dto as new () => unknown, { page: '0' });
    await rejects(dto as new () => unknown, { page: '-1' });
    await rejects(dto as new () => unknown, { page: '1.5' });
    await rejects(dto as new () => unknown, { pageSize: '0' });
    await rejects(dto as new () => unknown, { pageSize: '101' });
    await rejects(dto as new () => unknown, { pageSize: 'abc' });
  });

  it.each(dtos.map((d) => [d.name, d]))(
    '%s rejects bad sortDir, long search, unknown keys',
    async (_n, dto) => {
      await rejects(dto as new () => unknown, { sortDir: 'sideways' });
      await rejects(dto as new () => unknown, { search: 'x'.repeat(101) });
      await rejects(dto as new () => unknown, { limit: '500' });
    },
  );

  it('only accepts whitelisted sort columns', async () => {
    await expect(parse(AdminCustomersQueryDto, { sort: 'full_name' })).resolves.toBeTruthy();
    await rejects(AdminCustomersQueryDto, { sort: 'auth_user_id' });
    await rejects(AdminAppointmentQueryDto, { sort: 'notes;drop' });
    await rejects(AdminReviewsQueryDto, { sort: 'body' });
    await rejects(AdminPromoCodesQueryDto, { sort: 'value' });
    await rejects(LowStockQueryDto, { sort: 'is_low' });
  });

  it('validates list-specific filters', async () => {
    await rejects(AdminCustomersQueryDto, { status: 'banned' });
    await rejects(AdminAppointmentQueryDto, { from: '2026-02-30' });
    await rejects(AdminReviewsQueryDto, { rating: '6' });
    await rejects(PrescriptionQueryDto, { status: 'archived' });
    await rejects(AdminPromoCodesQueryDto, { status: 'paused' });
    await rejects(LowStockQueryDto, { branchId: 'not-a-uuid' });
    const ls = await parse(LowStockQueryDto, { includeAll: 'true' });
    expect(ls.includeAll).toBe(true);
    // Review status stays lenient (an unknown value means "no filter"), as before.
    await expect(parse(AdminReviewsQueryDto, { status: 'whatever' })).resolves.toBeTruthy();
  });
});

describe('pageRange / paginated / resolveSort', () => {
  it('computes inclusive PostgREST ranges', () => {
    expect(pageRange(1, 20)).toEqual({ page: 1, pageSize: 20, from: 0, to: 19 });
    expect(pageRange(3, 50)).toEqual({ page: 3, pageSize: 50, from: 100, to: 149 });
  });

  it('falls back safely when called without validated input', () => {
    expect(pageRange(undefined, undefined)).toEqual({ page: 1, pageSize: 20, from: 0, to: 19 });
    expect(pageRange(0, 1000).pageSize).toBe(100);
    expect(pageRange(-4, 10).page).toBe(1);
  });

  it('builds the orders-style envelope', () => {
    expect(paginated(['a', 'b'], 2, 2, 5)).toEqual({
      data: ['a', 'b'],
      page: 2,
      pageSize: 2,
      total: 5,
      totalPages: 3,
    });
    expect(paginated([], 1, 20, 0).totalPages).toBe(1);
    expect(paginated(['x'], 1, 20, null).total).toBe(1);
  });

  it('maps sort keys to columns with a default direction', () => {
    const cols = { created_at: 'created_at', name: 'full_name' };
    expect(resolveSort(undefined, cols, 'created_at', undefined)).toEqual({
      column: 'created_at',
      ascending: false,
    });
    expect(resolveSort('name', cols, 'created_at', 'asc')).toEqual({
      column: 'full_name',
      ascending: true,
    });
    expect(resolveSort('nope' as 'name', cols, 'created_at', undefined, 'asc').column).toBe(
      'created_at',
    );
  });
});
