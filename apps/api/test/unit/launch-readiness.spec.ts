import { ArgumentsHost, ConflictException, HttpException, Logger } from '@nestjs/common';
import { generateKeyPairSync, sign as signData } from 'node:crypto';
import { AllExceptionsFilter } from '../../src/common/all-exceptions.filter';
import { csvCell, csvDocument } from '../../src/common/csv';
import { assertImageUpload, sniffImageMime } from '../../src/common/image-upload';
import { maskPhone, redactPhones } from '../../src/common/redact';
import { sanitizeSearchTerm } from '../../src/common/search-term';
import {
  JwksCache,
  clientIp,
  verifiedAsymmetricSubject,
} from '../../src/common/user-aware-throttler.guard';
import { validate } from '../../src/config/env';
import { AuthFlowService } from '../../src/modules/auth/auth-flow.service';
import { pollingWindowMs } from '../../src/modules/cron/mpesa-polling.job';
import { OrderExpiryJob } from '../../src/modules/cron/order-expiry.job';
import { orderExpiresAt } from '../../src/modules/orders/orders.service';
import {
  MOCK_MPESA_SETTLE_MS,
  isMockMpesaId,
  isMockPesapalId,
  mockPesapalSubmit,
  mockReceipt,
  mockStkPushResponse,
  mockStkQuery,
} from '../../src/modules/payments/mock-payments';
import { PaymentsService } from '../../src/modules/payments/payments.service';

// ─── C3 mock payments ────────────────────────────────────────────────────────

describe('mock payments (C3/C9)', () => {
  const pushedAt = '2026-12-07T10:00:00.000Z';
  const t0 = Date.parse(pushedAt);
  const tx = (phone: string) => ({
    mpesa_ref: 'ws_MOCK_abc',
    customer_phone: phone,
    received_at: pushedAt,
  });

  it('issues ids and receipts that can never be mistaken for real ones', () => {
    const push = mockStkPushResponse();
    expect(isMockMpesaId(push.CheckoutRequestID)).toBe(true);
    expect(isMockMpesaId('ws_CO_123')).toBe(false);
    expect(isMockPesapalId('MOCK-1')).toBe(true);
    expect(isMockPesapalId('b3c1-real')).toBe(false);
    expect(mockReceipt()).toMatch(/^MOCK[0-9A-F]{8}$/);
  });

  it('fails a phone ending in 000 with ResultCode 1032', () => {
    expect(mockStkQuery(tx('254712345000'), t0).ResultCode).toBe('1032');
  });

  it('never settles a phone ending in 111', () => {
    expect(mockStkQuery(tx('254712345111'), t0 + 60 * 60_000).ResultCode).toBeUndefined();
  });

  it('settles any other phone only after the simulated PIN entry', () => {
    expect(mockStkQuery(tx('254712345678'), t0 + 1_000).ResultCode).toBeUndefined();
    expect(mockStkQuery(tx('254712345678'), t0 + MOCK_MPESA_SETTLE_MS).ResultCode).toBe('0');
  });

  it('sends the Pesapal "hosted page" to the storefront test screen', () => {
    const res = mockPesapalSubmit('https://shop.example/', { id: 'o-1', order_number: 'OPX-1' });
    const url = new URL(res.redirect_url);
    expect(url.origin + url.pathname).toBe('https://shop.example/payment/test');
    expect(url.searchParams.get('orderId')).toBe('o-1');
    expect(url.searchParams.get('method')).toBe('pesapal');
    expect(url.searchParams.get('ref')).toBe(res.order_tracking_id);
    expect(isMockPesapalId(res.order_tracking_id)).toBe(true);
  });
});

describe('PaymentsService mock gate and config (C2/C8/C9)', () => {
  const service = (env: Record<string, string | undefined>, mpesaConfigured = false) =>
    new PaymentsService(
      {} as never,
      { isConfigured: () => mpesaConfigured } as never,
      { isConfigured: () => false } as never,
      {} as never,
      {} as never,
      {} as never,
      { get: (key: string) => env[key] } as never,
      {} as never,
    );

  it('answers 404 to mockComplete unless PAYMENTS_MODE=mock', async () => {
    await expect(
      service({ PAYMENTS_MODE: 'provider' }).mockComplete('u', 'ws_MOCK_x', 'success'),
    ).rejects.toMatchObject({ status: 404 });
    await expect(service({}).mockComplete('u', 'MOCK-x', 'success')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('lists cash on delivery first, then the simulated rails, in mock mode', () => {
    expect(service({ PAYMENTS_MODE: 'mock' }).paymentsConfig()).toEqual({
      mode: 'mock',
      methods: ['cod', 'mpesa', 'pesapal'],
      promoCodes: false,
    });
  });

  it('drops cod when COD_ENABLED=false and unconfigured rails outside mock mode', () => {
    const config = service(
      { COD_ENABLED: 'false', NODE_ENV: 'development' },
      true,
    ).paymentsConfig();
    expect(config.methods).toEqual(['mpesa']);
    expect(config.mode).toBe('sandbox');
  });
});

// ─── C5 / C6 helpers ─────────────────────────────────────────────────────────

describe('orderExpiresAt (C5)', () => {
  it('is created_at + TTL for an order awaiting payment', () => {
    expect(
      orderExpiresAt({ status: 'pending_payment', created_at: '2026-12-07T10:00:00.000Z' }, 60),
    ).toBe('2026-12-07T11:00:00.000Z');
  });

  it('is null for any other status, including COD orders (received)', () => {
    expect(orderExpiresAt({ status: 'received', created_at: '2026-12-07T10:00:00Z' }, 60)).toBe(
      null,
    );
  });
});

describe('sanitizeSearchTerm (C6)', () => {
  it('strips PostgREST filter grammar so a search cannot add a clause', () => {
    // `.` stays (emails); without `,` `(` `)` it cannot start another filter.
    expect(sanitizeSearchTerm('a,status.eq.paid),(x')).toBe('a status.eq.paid x');
    expect(sanitizeSearchTerm('50%*')).toBe('50');
    expect(sanitizeSearchTerm('  OPX-2026-000123 ')).toBe('OPX-2026-000123');
    expect(sanitizeSearchTerm(undefined)).toBe('');
    expect(sanitizeSearchTerm('x'.repeat(300))).toHaveLength(100);
  });
});

describe('pollingWindowMs (payments hardening)', () => {
  it('covers the whole order TTL plus a margin, never less than an hour', () => {
    expect(pollingWindowMs(60)).toBe(70 * 60_000);
    expect(pollingWindowMs(180)).toBe(190 * 60_000);
    expect(pollingWindowMs(5)).toBe(70 * 60_000);
  });
});

describe('csv (C6 exports)', () => {
  it('quotes per RFC 4180 and neutralises formulas', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+254712345678')).toBe("'+254712345678");
    expect(csvCell(-12.5)).toBe('-12.5');
    expect(csvCell('-12.5')).toBe('-12.5');
    expect(csvCell(null)).toBe('');
  });

  it('writes a BOM, a header and CRLF line endings', () => {
    expect(csvDocument(['a', 'b'], [[1, 'x']])).toBe('﻿a,b\r\n1,x\r\n');
  });
});

describe('redact (log PII)', () => {
  it('masks a phone to country code + last three digits', () => {
    expect(maskPhone('254712345678')).toBe('2547*****678');
    expect(maskPhone(null)).toBe('(none)');
    expect(maskPhone('123')).toBe('***');
  });

  it('redacts Kenyan numbers in free text but keeps order numbers and amounts', () => {
    const out = redactPhones('STK to 254712345678 / 0712345678 for OPX-2026-000123, KES 1500');
    expect(out).not.toContain('254712345678');
    expect(out).not.toContain('0712345678');
    expect(out).toContain('OPX-2026-000123');
    expect(out).toContain('KES 1500');
  });
});

describe('image uploads (security)', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);

  it('sniffs the real type from the bytes', () => {
    expect(sniffImageMime(png)).toBe('image/png');
    expect(sniffImageMime(jpeg)).toBe('image/jpeg');
    expect(sniffImageMime(Buffer.from('<svg onload=alert(1)>'))).toBeNull();
  });

  it('accepts a matching file and rejects a disguised or oversized one', () => {
    expect(assertImageUpload({ buffer: png, mimetype: 'image/png', size: png.length })).toEqual({
      mime: 'image/png',
      extension: 'png',
    });
    expect(() =>
      assertImageUpload({ buffer: Buffer.from('<html>'), mimetype: 'image/png', size: 6 }),
    ).toThrow();
    expect(() => assertImageUpload({ buffer: jpeg, mimetype: 'image/png', size: 12 })).toThrow(
      /do not match/,
    );
    expect(() =>
      assertImageUpload({ buffer: png, mimetype: 'image/png', size: 5 * 1024 * 1024 + 1 }),
    ).toThrow(/5 MB/);
  });
});

// ─── Configuration ───────────────────────────────────────────────────────────

describe('env validation (security)', () => {
  const production = {
    NODE_ENV: 'production',
    SUPABASE_URL: 'https://proj.supabase.co',
    SUPABASE_PUBLIC_URL: 'https://proj.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'real-service-key',
    SUPABASE_ANON_KEY: 'real-anon-key',
    SUPABASE_JWT_SECRET: 'a-real-secret-that-is-long-enough-to-pass-validation',
    CORS_ORIGINS: 'https://shop.example',
    WEB_APP_URL: 'https://shop.example',
    PAYMENTS_MODE: 'mock',
    ALLOW_MOCK_PAYMENTS_IN_PRODUCTION: 'true',
  };

  it('boots a mock-payments production deployment without provider credentials', () => {
    expect(() => validate(production)).not.toThrow();
  });

  it('refuses mock payments in production without the explicit opt-in', () => {
    const { ALLOW_MOCK_PAYMENTS_IN_PRODUCTION: _omit, ...noOptIn } = production;
    expect(() => validate(noOptIn)).toThrow(/ALLOW_MOCK_PAYMENTS_IN_PRODUCTION=true/);
    expect(() => validate({ ...production, ALLOW_MOCK_PAYMENTS_IN_PRODUCTION: 'yes' })).toThrow(
      /PAYMENTS_MODE/,
    );
    expect(() => validate({ ...noOptIn, NODE_ENV: 'development' })).not.toThrow();
  });

  it('refuses MFA_ENFORCEMENT_ENABLED=false in production without the explicit opt-in', () => {
    expect(() => validate({ ...production, MFA_ENFORCEMENT_ENABLED: ' FALSE ' })).toThrow(
      /ALLOW_MFA_OFF_IN_PRODUCTION=true/,
    );
    expect(() =>
      validate({
        ...production,
        MFA_ENFORCEMENT_ENABLED: 'false',
        ALLOW_MFA_OFF_IN_PRODUCTION: 'yes',
      }),
    ).toThrow(/MFA_ENFORCEMENT_ENABLED/);
  });

  it('allows MFA_ENFORCEMENT_ENABLED=false in production with the opt-in', () => {
    expect(() =>
      validate({
        ...production,
        MFA_ENFORCEMENT_ENABLED: 'false',
        ALLOW_MFA_OFF_IN_PRODUCTION: ' TRUE ',
      }),
    ).not.toThrow();
  });

  it('still allows it outside production (the e2e fixtures need it)', () => {
    expect(() =>
      validate({ ...production, NODE_ENV: 'test', MFA_ENFORCEMENT_ENABLED: 'false' }),
    ).not.toThrow();
  });

  it('requires provider credentials in production when not in mock mode', () => {
    expect(() => validate({ ...production, PAYMENTS_MODE: 'provider' })).toThrow(
      /MPESA_CONSUMER_KEY/,
    );
  });
});

// ─── Error shape (C7) ────────────────────────────────────────────────────────

describe('AllExceptionsFilter keeps a service-chosen code (C7)', () => {
  function run(exception: unknown) {
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const request = { method: 'POST', url: '/api/x', headers: {} };
    const host = {
      switchToHttp: () => ({ getResponse: () => response, getRequest: () => request }),
    } as unknown as ArgumentsHost;
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    new AllExceptionsFilter().catch(exception, host);
    return response.json.mock.calls[0][0] as Record<string, unknown>;
  }

  afterEach(() => jest.restoreAllMocks());

  it('returns the payload code instead of the status-derived one', () => {
    const body = run(
      new ConflictException({
        code: 'ORDER_NOT_PAYABLE',
        message: 'This order is not awaiting payment.',
      }),
    );
    expect(body).toMatchObject({
      statusCode: 409,
      code: 'ORDER_NOT_PAYABLE',
      message: 'This order is not awaiting payment.',
    });
  });

  it('falls back to the status-derived code when there is none', () => {
    expect(run(new ConflictException('nope')).code).toBe('CONFLICT');
  });

  it('ignores a code that is not a stable identifier', () => {
    expect(run(new ConflictException({ code: 'drop table', message: 'x' })).code).toBe('CONFLICT');
  });

  it('passes retryAfterSeconds through on a 429', () => {
    const body = run(
      new HttpException({ code: 'AUTH_RATE_LIMITED', message: 'slow', retryAfterSeconds: 30 }, 429),
    );
    expect(body).toMatchObject({
      statusCode: 429,
      code: 'AUTH_RATE_LIMITED',
      retryAfterSeconds: 30,
    });
  });
});

// ─── GoTrue (payments hardening / auth) ──────────────────────────────────────

describe('AuthFlowService GoTrue errors', () => {
  const service = () =>
    new AuthFlowService({
      get: (key: string) =>
        ({ SUPABASE_URL: 'http://gotrue.test', SUPABASE_ANON_KEY: 'anon' })[key],
    } as never);

  afterEach(() => jest.restoreAllMocks());

  it('maps a GoTrue 429 to 429 AUTH_RATE_LIMITED with Retry-After', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ msg: 'rate limited' }), {
        status: 429,
        headers: { 'retry-after': '45' },
      }),
    );
    await expect(service().login('a@b.c', 'pw')).rejects.toMatchObject({
      status: 429,
      response: expect.objectContaining({ code: 'AUTH_RATE_LIMITED', retryAfterSeconds: 45 }),
    });
  });

  it('maps a network failure or timeout to 503 without echoing it', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.1:9999'));
    const error = (await service()
      .login('a@b.c', 'pw')
      .catch((e: unknown) => e)) as HttpException;
    expect(error.getStatus()).toBe(503);
    expect(error.message).not.toContain('ECONNREFUSED');
  });
});

// ─── Throttler identity ──────────────────────────────────────────────────────

describe('throttler JWKS verification (asymmetric JWTs)', () => {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

  function setup(alg: 'ES256' | 'RS256') {
    const { privateKey, publicKey } =
      alg === 'ES256'
        ? generateKeyPairSync('ec', { namedCurve: 'P-256' })
        : generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg };
    const fetchImpl = jest.fn(
      async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }),
    );
    const cache = new JwksCache(
      () => 'https://proj.supabase.co/auth/v1/.well-known/jwks.json',
      fetchImpl as never,
    );
    const token = (payload: object, kid = 'k1') => {
      const head = `${b64({ alg, kid, typ: 'JWT' })}.${b64(payload)}`;
      const sig = signData(
        'sha256',
        Buffer.from(head),
        alg === 'ES256' ? { key: privateKey, dsaEncoding: 'ieee-p1363' } : privateKey,
      );
      return `${head}.${sig.toString('base64url')}`;
    };
    return { cache, token, fetchImpl };
  }

  it.each(['ES256', 'RS256'] as const)('verifies a %s token against the JWKS', async (alg) => {
    const { cache, token } = setup(alg);
    await cache.refresh();
    expect(verifiedAsymmetricSubject(token({ sub: 'user-1' }), cache)).toBe('user-1');
  });

  it('rejects a tampered payload and an unknown key', async () => {
    const { cache, token } = setup('ES256');
    await cache.refresh();
    const [h, , s] = token({ sub: 'user-1' }).split('.');
    expect(verifiedAsymmetricSubject(`${h}.${b64({ sub: 'victim' })}.${s}`, cache)).toBeNull();
    expect(verifiedAsymmetricSubject(token({ sub: 'user-1' }, 'other'), cache)).toBeNull();
  });

  it('never blocks: before the keys arrive the token is unverified (IP bucket)', () => {
    const { cache, token, fetchImpl } = setup('ES256');
    expect(verifiedAsymmetricSubject(token({ sub: 'user-1' }), cache)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1); // background refresh started
  });
});

describe('clientIp (rate-limit key)', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('uses req.ip (X-Forwarded-For via trust proxy) by default', () => {
    expect(clientIp({ ip: '1.2.3.4', headers: { 'x-real-ip': '9.9.9.9' } } as never)).toBe(
      '1.2.3.4',
    );
  });

  it('uses X-Real-IP only when configured and a proxy is trusted', () => {
    process.env.CLIENT_IP_HEADER = 'x-real-ip';
    process.env.TRUST_PROXY_HOPS = '1';
    expect(clientIp({ ip: '1.2.3.4', headers: { 'x-real-ip': '9.9.9.9' } } as never)).toBe(
      '9.9.9.9',
    );
    process.env.TRUST_PROXY_HOPS = '0';
    expect(clientIp({ ip: '1.2.3.4', headers: { 'x-real-ip': '9.9.9.9' } } as never)).toBe(
      '1.2.3.4',
    );
  });

  describe('behind the Cloudflare Worker', () => {
    const secret = 's'.repeat(40);
    const from = (headers: Record<string, string>) => clientIp({ ip: '1.2.3.4', headers } as never);

    it('believes the reported address only with the shared secret', () => {
      process.env.API_GATEWAY_SECRET = secret;
      expect(from({ 'x-optex-gateway': secret, 'x-optex-client-ip': '9.9.9.9' })).toBe('9.9.9.9');
      expect(from({ 'x-optex-client-ip': '9.9.9.9' })).toBe('1.2.3.4');
      expect(from({ 'x-optex-gateway': 'x'.repeat(40), 'x-optex-client-ip': '9.9.9.9' })).toBe(
        '1.2.3.4',
      );
      expect(from({ 'x-optex-gateway': secret, 'x-optex-client-ip': 'junk value' })).toBe(
        '1.2.3.4',
      );
    });

    it('believes nobody when no secret is configured', () => {
      delete process.env.API_GATEWAY_SECRET;
      expect(from({ 'x-optex-gateway': '', 'x-optex-client-ip': '9.9.9.9' })).toBe('1.2.3.4');
    });
  });
});

// ─── C5 expiry cron ──────────────────────────────────────────────────────────

describe('OrderExpiryJob.expireDue (C5)', () => {
  /** A PostgREST-ish builder: every filter returns itself; awaiting yields `result`. */
  function builder(result: unknown, filters: [string, unknown[]][]) {
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'neq', 'or', 'lt', 'order', 'limit']) {
      b[m] = (...args: unknown[]) => {
        filters.push([m, args]);
        return b;
      };
    }
    b.then = (resolve: (v: unknown) => unknown) => resolve(result);
    return b;
  }

  function harness(rpcResults: boolean[]) {
    const filters: [string, unknown[]][] = [];
    const orders = [
      { id: 'o1', order_number: 'OPX-1', customer_id: 'c1' },
      { id: 'o2', order_number: 'OPX-2', customer_id: 'c2' },
    ];
    const from = jest.fn((table: string) =>
      builder(
        table === 'orders' ? { data: orders, error: null } : { data: [], error: null },
        filters,
      ),
    );
    const rpc = jest.fn(async () => ({ data: rpcResults.shift(), error: null }));
    const notify = jest.fn(async () => undefined);
    const job = new OrderExpiryJob(
      { client: { from, rpc } } as never,
      { adminReconcileImpl: jest.fn() } as never,
      { notifyTemplate: notify } as never,
      { claim: async () => true } as never,
      { get: () => 60 } as never,
    );
    return { job, filters, rpc, notify };
  }

  it('never selects cash-on-delivery orders and uses the TTL cutoff', async () => {
    const { job, filters } = harness([true, true]);
    const now = Date.parse('2026-12-07T12:00:00.000Z');
    await job.expireDue(now);
    expect(filters).toContainEqual(['eq', ['status', 'pending_payment']]);
    // NULL payment_method expires too (review fix #7); COD never does.
    expect(filters).toContainEqual(['or', ['payment_method.is.null,payment_method.neq.cod']]);
    expect(filters).toContainEqual(['lt', ['created_at', '2026-12-07T11:00:00.000Z']]);
  });

  it('notifies only the customers whose order the database actually expired', async () => {
    // o1 expired; o2 was paid at the last moment (the RPC re-checks under lock).
    const { job, rpc, notify } = harness([true, false]);
    expect(await job.expireDue()).toBe(1);
    expect(rpc).toHaveBeenCalledWith('expire_unpaid_order', {
      p_order_id: 'o1',
      p_ttl_minutes: 60,
      p_pesapal_grace_minutes: 15,
    });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      'c1',
      'order',
      'order.expired',
      { order_number: 'OPX-1', ttl_minutes: 60 },
      '/orders/o1/tracking',
    );
  });
});
