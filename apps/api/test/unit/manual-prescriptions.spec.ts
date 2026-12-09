import { BadRequestException, NotFoundException, ValidationPipe } from '@nestjs/common';
import type { AuthUser } from '../../src/auth/auth-user';
import type { SupabaseService } from '../../src/supabase/supabase.service';
import type { AuditLogService } from '../../src/modules/audit-log/audit-log.service';
import { ManualPrescriptionDto } from '../../src/modules/prescriptions/dto/manual-prescription.dto';
import {
  isOnStep,
  manualPrescriptionProblems,
  manualPrescriptionRow,
} from '../../src/modules/prescriptions/manual-prescription.rules';
import { PrescriptionsService } from '../../src/modules/prescriptions/prescriptions.service';

/**
 * Typed-in prescriptions (`POST /prescriptions/manual`, migration 0108) and
 * the order-ownership check on uploads. No database: the DTO runs through the
 * same ValidationPipe options as `main.ts`, and the service talks to a fake
 * Supabase client that records what it was asked.
 */

const pipe = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
  transformOptions: { enableImplicitConversion: true },
});

const parse = (body: Record<string, unknown>): Promise<ManualPrescriptionDto> =>
  pipe.transform(body, { type: 'body', metatype: ManualPrescriptionDto });

const valid = { sphere_od: -1.25, sphere_os: -1.5, cyl_od: -0.5, axis_od: 90, pd: 62 };

describe('isOnStep', () => {
  it('accepts values on the grid, negative ones included', () => {
    expect(isOnStep(-1.25, 0.25)).toBe(true);
    expect(isOnStep(0, 0.25)).toBe(true);
    expect(isOnStep(31.5, 0.5)).toBe(true);
    // A sum built in a client can drift by an ulp.
    expect(isOnStep(0.1 + 0.2 + 0.45, 0.25)).toBe(true);
  });

  it('refuses values between steps and non-numbers', () => {
    expect(isOnStep(-1.3, 0.25)).toBe(false);
    expect(isOnStep(31.25, 0.5)).toBe(false);
    expect(isOnStep(Number.NaN, 0.25)).toBe(false);
  });
});

describe('ManualPrescriptionDto', () => {
  it('takes a full prescription', async () => {
    const dto = await parse({ ...valid, add_od: 2, add_os: 2.25 });
    expect(dto.sphere_od).toBe(-1.25);
    expect(dto.add_os).toBe(2.25);
  });

  it('needs a sphere for each eye', async () => {
    await expect(parse({ sphere_od: -1 })).rejects.toThrow();
  });

  it.each([
    ['sphere_od', -20.25],
    ['sphere_os', 20.5],
    ['sphere_od', -1.1],
    ['cyl_od', -6.25],
    ['cyl_os', 0.1],
    ['axis_od', 181],
    ['axis_od', -1],
    ['axis_od', 12.5],
    ['add_od', 4.25],
    ['add_os', -0.25],
    ['pd', 49.5],
    ['pd', 80.5],
    ['pd', 62.2],
    ['pd_od', 24.5],
    ['pd_os', 40.5],
  ])('rejects %s = %p', async (field, value) => {
    await expect(parse({ ...valid, [field]: value })).rejects.toThrow();
  });

  it('refuses fields it does not declare', async () => {
    await expect(parse({ ...valid, source: 'consultation' })).rejects.toThrow();
  });
});

describe('manualPrescriptionProblems', () => {
  it('is happy with a consistent prescription', () => {
    expect(manualPrescriptionProblems(valid)).toEqual([]);
    expect(manualPrescriptionProblems({ sphere_od: 0, sphere_os: 0 })).toEqual([]);
    expect(
      manualPrescriptionProblems({ sphere_od: 0, sphere_os: 0, pd_od: 31, pd_os: 31 }),
    ).toEqual([]);
  });

  it('asks for an axis beside a cylinder, per eye', () => {
    const problems = manualPrescriptionProblems({ sphere_od: 0, sphere_os: 0, cyl_os: -1 });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('left eye');
  });

  it('treats a zero cylinder as no cylinder', () => {
    expect(manualPrescriptionProblems({ cyl_od: 0 })).toEqual([]);
    expect(manualPrescriptionProblems({ cyl_od: 0, axis_od: 90 })).toHaveLength(1);
  });

  it('refuses an axis on its own', () => {
    expect(manualPrescriptionProblems({ axis_od: 90 })[0]).toContain('right eye');
  });

  it('takes PD as one number or one per eye, not both or half', () => {
    expect(manualPrescriptionProblems({ pd: 62, pd_od: 31 })).toHaveLength(1);
    expect(manualPrescriptionProblems({ pd_os: 31 })).toHaveLength(1);
  });
});

describe('manualPrescriptionRow', () => {
  it('is a fileless, pending, manual row for the customer', () => {
    const row = manualPrescriptionRow('cust-1', { ...valid, cyl_os: 0 });
    expect(row).toMatchObject({
      customer_id: 'cust-1',
      source: 'manual',
      status: 'pending',
      file_url: null,
      sphere_od: -1.25,
      cyl_od: -0.5,
      axis_od: 90,
      cyl_os: null,
      axis_os: null,
      pd: 62,
      pd_od: null,
      add_od: null,
    });
  });
});

// ── Service, against a recording fake of the Supabase client ────────────────

interface Call {
  table: string;
  op: string;
  args: unknown[];
}

function fakeSupabase(opts: { orderOwned?: boolean } = {}) {
  const calls: Call[] = [];
  const stored: string[] = [];
  const result = (table: string, single: boolean) => {
    if (table === 'customers') return { data: { id: 'cust-1' }, error: null };
    if (table === 'orders')
      return { data: opts.orderOwned ? { id: 'order-1' } : null, error: null };
    if (table === 'prescriptions' && single) {
      const insert = calls.find((c) => c.table === 'prescriptions' && c.op === 'insert');
      return { data: { id: 'rx-1', ...(insert?.args[0] as object) }, error: null };
    }
    return { data: null, error: null };
  };
  const client = {
    from(table: string) {
      const builder: Record<string, unknown> = {};
      for (const op of ['select', 'eq', 'in', 'insert', 'order', 'limit']) {
        builder[op] = (...args: unknown[]) => {
          calls.push({ table, op, args });
          return builder;
        };
      }
      builder.maybeSingle = async () => result(table, false);
      builder.single = async () => result(table, true);
      return builder;
    },
    storage: {
      from: () => ({
        upload: async (path: string) => {
          stored.push(path);
          return { error: null };
        },
        remove: async () => ({ error: null }),
      }),
    },
  };
  const service = new PrescriptionsService(
    { client } as unknown as SupabaseService,
    {} as AuditLogService,
  );
  return { service, calls, stored };
}

const user = { id: 'auth-1', email: 'a@b.test' } as AuthUser;

describe('PrescriptionsService.createManual', () => {
  it('inserts a manual row for the caller and returns it', async () => {
    const { service, calls } = fakeSupabase();
    const row = await service.createManual(user, await parse(valid));
    const insert = calls.find((c) => c.table === 'prescriptions' && c.op === 'insert');
    expect(insert?.args[0]).toMatchObject({
      customer_id: 'cust-1',
      source: 'manual',
      status: 'pending',
    });
    expect(row.id).toBe('rx-1');
  });

  it('answers cross-field problems with a 400 and writes nothing', async () => {
    const { service, calls } = fakeSupabase();
    await expect(
      service.createManual(user, await parse({ sphere_od: 0, sphere_os: 0, cyl_od: -1 })),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(calls.some((c) => c.op === 'insert')).toBe(false);
  });
});

describe('PrescriptionsService.upload order ownership', () => {
  const pdf = {
    originalname: 'rx.pdf',
    buffer: Buffer.from('%PDF-1.4 unit fixture'),
    mimetype: 'application/pdf',
    size: 21,
  };

  it('404s an order that is not the caller’s, before storing anything', async () => {
    const { service, stored } = fakeSupabase({ orderOwned: false });
    await expect(
      service.upload(user, pdf, { order_id: '00000000-0000-0000-0000-000000000001' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(stored).toHaveLength(0);
  });

  it('checks the order against the caller’s customer id and then stores', async () => {
    const { service, calls, stored } = fakeSupabase({ orderOwned: true });
    await service.upload(user, pdf, { order_id: '00000000-0000-0000-0000-000000000001' });
    const orderFilters = calls.filter((c) => c.table === 'orders' && c.op === 'eq');
    expect(orderFilters.map((c) => c.args)).toEqual([
      ['id', '00000000-0000-0000-0000-000000000001'],
      ['customer_id', 'cust-1'],
    ]);
    expect(stored).toHaveLength(1);
  });

  it('does not look up an order when none is given', async () => {
    const { service, calls } = fakeSupabase();
    await service.upload(user, pdf, {});
    expect(calls.some((c) => c.table === 'orders')).toBe(false);
  });
});

describe('PrescriptionsService.listMine', () => {
  it('lists the customer’s uploads and typed-in prescriptions, with source and power', async () => {
    const { service, calls } = fakeSupabase();
    await service.listMine(user);
    const inFilter = calls.find((c) => c.table === 'prescriptions' && c.op === 'in');
    expect(inFilter?.args).toEqual(['source', ['upload', 'manual']]);
    const select = calls.find((c) => c.table === 'prescriptions' && c.op === 'select');
    for (const column of ['source', 'add_od', 'add_os', 'pd_od', 'pd_os', 'sphere_od']) {
      expect(String(select?.args[0])).toContain(column);
    }
  });
});
