import {
  FINAL_TX_STATUSES,
  TX_STATUS,
  darajaTimestamp,
  resolvePaymentsMode,
  isProd,
  normalizeKenyanMsisdn,
  providerEnvironment,
} from '../../src/modules/payments/payments.constants';

/**
 * Unit tests for the payment helpers (audit F-08).
 *
 * Lives under `test/` rather than beside the source: `apps/api/tsconfig.json`
 * deliberately scopes `include` to `src/**` with `types: ["node"]`, so that
 * tests never reach the build output. A colocated spec compiles without Jest's
 * globals and turns `pnpm -r typecheck` red. `test/tsconfig.json` is the one
 * that carries the jest types.
 *
 * Every one of these was previously reachable only by booting the whole
 * `AppModule` and posting to a real database — so in practice the edge cases
 * simply were not covered. `normalizeKenyanMsisdn` in particular decides which
 * phone number a customer's STK push goes to; getting it wrong sends the
 * payment prompt to the wrong handset, and nothing tested it directly.
 */
describe('normalizeKenyanMsisdn', () => {
  // The four shapes a Kenyan customer might realistically type, all of which
  // have to end up identical before they reach Daraja.
  it.each([
    ['0712345678', '254712345678'],
    ['+254712345678', '254712345678'],
    ['254712345678', '254712345678'],
    ['712345678', '254712345678'],
  ])('normalises %s to %s', (input, expected) => {
    expect(normalizeKenyanMsisdn(input)).toBe(expected);
  });

  it('accepts the 01 range as well as 07', () => {
    // Safaricom issues 011x numbers; treating them as invalid would refuse
    // payment from a real and growing block of customers.
    expect(normalizeKenyanMsisdn('0112345678')).toBe('254112345678');
    expect(normalizeKenyanMsisdn('112345678')).toBe('254112345678');
  });

  it('strips whatever punctuation people type', () => {
    expect(normalizeKenyanMsisdn('+254 712 345 678')).toBe('254712345678');
    expect(normalizeKenyanMsisdn('0712-345-678')).toBe('254712345678');
    expect(normalizeKenyanMsisdn('(0712) 345 678')).toBe('254712345678');
  });

  it.each([
    ['', 'empty'],
    ['abcdefgh', 'no digits at all'],
    ['071234567', 'one digit short'],
    ['07123456789', 'one digit long'],
    ['254512345678', 'not a mobile prefix'],
    ['1234567890', 'not Kenyan'],
  ])('rejects %s (%s)', (input) => {
    // Returning null rather than a best guess matters: a wrong-but-plausible
    // MSISDN sends someone else the payment prompt.
    expect(normalizeKenyanMsisdn(input)).toBeNull();
  });

  it('does not throw on null or undefined input', () => {
    expect(normalizeKenyanMsisdn(null as unknown as string)).toBeNull();
    expect(normalizeKenyanMsisdn(undefined as unknown as string)).toBeNull();
  });
});

describe('darajaTimestamp', () => {
  it('formats as YYYYMMDDHHmmss with zero padding', () => {
    // Single-digit months, days, hours and minutes are exactly where an
    // unpadded implementation produces a 13-character string Daraja rejects.
    // 06:07:03Z is 09:07:03 in Nairobi.
    expect(darajaTimestamp(new Date(Date.UTC(2026, 0, 5, 6, 7, 3)))).toBe('20260105090703');
  });

  it('handles a two-digit date without padding it further', () => {
    expect(darajaTimestamp(new Date(Date.UTC(2026, 11, 25, 20, 59, 59)))).toBe('20261225235959');
  });

  it('is Africa/Nairobi (UTC+3) whatever the host timezone, rolling the date over', () => {
    // 22:30Z on 31 Dec is already 01:30 on 1 Jan in Nairobi.
    expect(darajaTimestamp(new Date(Date.UTC(2026, 11, 31, 22, 30, 0)))).toBe('20270101013000');
  });

  it('is always exactly 14 characters', () => {
    for (const d of [new Date(2026, 0, 1, 0, 0, 0), new Date(2026, 11, 31, 23, 59, 59)]) {
      expect(darajaTimestamp(d)).toHaveLength(14);
    }
  });
});

describe('resolvePaymentsMode (C2)', () => {
  it('is mock whenever PAYMENTS_MODE=mock, even in production', () => {
    expect(resolvePaymentsMode({ NODE_ENV: 'production', PAYMENTS_MODE: 'mock' })).toBe('mock');
  });

  it('is sandbox outside production, and when either rail is pinned to sandbox', () => {
    expect(resolvePaymentsMode({ NODE_ENV: 'development' })).toBe('sandbox');
    expect(resolvePaymentsMode({ NODE_ENV: 'production', MPESA_ENV: 'sandbox' })).toBe('sandbox');
    expect(resolvePaymentsMode({ NODE_ENV: 'production', PESAPAL_ENV: 'sandbox' })).toBe('sandbox');
  });

  it('is live only when both rails resolve to production', () => {
    expect(resolvePaymentsMode({ NODE_ENV: 'production' })).toBe('live');
    expect(
      resolvePaymentsMode({
        NODE_ENV: 'development',
        MPESA_ENV: 'production',
        PESAPAL_ENV: 'production',
      }),
    ).toBe('live');
  });
});

describe('isProd', () => {
  it('is true only for the exact string "production"', () => {
    expect(isProd('production')).toBe(true);
    // Anything else must fall back to the sandbox host — this is the switch
    // that keeps dev and CI off the live money rails, so a fuzzy match here
    // would be dangerous rather than convenient.
    expect(isProd('Production')).toBe(false);
    expect(isProd('prod')).toBe(false);
    expect(isProd('development')).toBe(false);
    expect(isProd(undefined)).toBe(false);
  });
});

describe('providerEnvironment', () => {
  it('follows NODE_ENV when no override is set — the behaviour before MPESA_ENV existed', () => {
    expect(providerEnvironment('production', undefined)).toBe('production');
    expect(providerEnvironment('development', undefined)).toBe('sandbox');
    expect(providerEnvironment('test', undefined)).toBe('sandbox');
    expect(providerEnvironment(undefined, undefined)).toBe('sandbox');
  });

  it('lets a production deployment pin the sandbox for the testing phase', () => {
    expect(providerEnvironment('production', 'sandbox')).toBe('sandbox');
  });

  it('honours an explicit production override outside production too', () => {
    expect(providerEnvironment('development', 'production')).toBe('production');
  });
});

describe('FINAL_TX_STATUSES', () => {
  it('covers every terminal status and excludes pending', () => {
    // A webhook that re-applies a terminal transaction double-credits an order.
    expect(FINAL_TX_STATUSES).toContain(TX_STATUS.MATCHED);
    expect(FINAL_TX_STATUSES).toContain(TX_STATUS.FAILED);
    expect(FINAL_TX_STATUSES).toContain(TX_STATUS.REVERSED);
    expect(FINAL_TX_STATUSES).not.toContain(TX_STATUS.PENDING);
  });

  it('has an entry for every status except pending', () => {
    // Guards against someone adding a status to TX_STATUS and forgetting to
    // classify it — the new value would silently be treated as non-terminal.
    const all = Object.values(TX_STATUS);
    expect(FINAL_TX_STATUSES).toHaveLength(all.length - 1);
  });
});
