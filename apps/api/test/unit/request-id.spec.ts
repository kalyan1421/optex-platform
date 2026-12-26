import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { AuthUser } from '../../src/auth/auth-user';
import { RequestIdPipe } from '../../src/common/request-id';
import { lineRequestId } from '../../src/modules/orders/reorder.service';
import { PrescriptionsService } from '../../src/modules/prescriptions/prescriptions.service';

/** Request ids (0110): what needs no database, or a database that misbehaves. */

describe('RequestIdPipe', () => {
  const pipe = new RequestIdPipe();

  it('lets a request without an id through', () => {
    expect(pipe.transform(undefined)).toBeUndefined();
    expect(pipe.transform('')).toBeUndefined();
  });

  it.each([
    'c0a8012e-6f0b-4d1c-9d0a-1f7e0a7b9c11', // the website: crypto.randomUUID()
    '1766755200000000-483920117', // the app: a queued prescription's job id
  ])('accepts %s', (id) => {
    expect(pipe.transform(id)).toBe(id);
  });

  it.each(['1234567', 'a'.repeat(65), 'two words', 'a:b:c:d:e', '../../etc', ['a-good-one', 'x']])(
    'refuses %p',
    (id) => {
      expect(() => pipe.transform(id)).toThrow(BadRequestException);
    },
  );
});

describe('lineRequestId', () => {
  const plain = { productId: 'p1', lensOption: undefined };
  const tinted = { productId: 'p1', lensOption: { tint: 'grey' } };

  it('is the same for the same line, and differs per line and per request', () => {
    expect(lineRequestId('request-1', plain)).toBe(lineRequestId('request-1', { ...plain }));
    const all = [
      lineRequestId('request-1', plain),
      lineRequestId('request-1', tinted),
      lineRequestId('request-1', { productId: 'p2', lensOption: undefined }),
      lineRequestId('request-2', plain),
    ];
    expect(new Set(all).size).toBe(4);
  });

  it('fits the 100 characters the database allows', () => {
    expect(lineRequestId('x'.repeat(64), tinted)!.length).toBeLessThanOrEqual(100);
  });

  it('is absent when the request has no id', () => {
    expect(lineRequestId(undefined, plain)).toBeUndefined();
  });
});

describe('PrescriptionsService.upload when the insert is not confirmed', () => {
  const user = { id: 'auth-1' } as AuthUser;
  const pdf = {
    originalname: 'rx.pdf',
    buffer: Buffer.from('%PDF-1.4 unit fixture'),
    mimetype: 'application/pdf',
    size: 21,
  };
  const LOST = { message: 'TypeError: fetch failed', code: '' };

  /** [lookup] is what asking for the row afterwards answers. */
  function setup(insertError: object, lookup: { data: unknown; error: unknown }) {
    const removed: string[] = [];
    const client = {
      from(table: string) {
        const b: Record<string, unknown> = {};
        for (const op of ['select', 'eq', 'insert']) b[op] = () => b;
        b.maybeSingle = async () =>
          table === 'customers' ? { data: { id: 'cust-1' }, error: null } : lookup;
        b.single = async () => ({ data: null, error: insertError });
        return b;
      },
      storage: {
        from: () => ({
          upload: async () => ({ error: null }),
          remove: async (paths: string[]) => {
            removed.push(...paths);
            return { error: null };
          },
        }),
      },
    };
    const service = new PrescriptionsService({ client } as never, {} as never);
    return { service, removed };
  }

  it('answers with the row, and keeps its file, when it was stored after all', async () => {
    const { service, removed } = setup(LOST, { data: { id: 'rx-1' }, error: null });
    await expect(service.upload(user, pdf, {})).resolves.toEqual({ id: 'rx-1' });
    expect(removed).toEqual([]);
  });

  it('removes the file and asks for another try when it was not stored', async () => {
    const { service, removed } = setup(LOST, { data: null, error: null });
    await expect(service.upload(user, pdf, {})).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(removed).toHaveLength(1);
  });

  it('keeps the file when it cannot be found out', async () => {
    const { service, removed } = setup(LOST, { data: null, error: LOST });
    await expect(service.upload(user, pdf, {})).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(removed).toEqual([]);
  });

  it('hides the database’s own words when it refuses the row', async () => {
    const { service, removed } = setup(
      { code: '23514', message: 'violates check constraint "prescriptions_source_check"' },
      { data: null, error: null },
    );
    await expect(service.upload(user, pdf, {})).rejects.toThrow(
      'The request conflicts with the data rules for this record.',
    );
    expect(removed).toHaveLength(1);
  });
});
