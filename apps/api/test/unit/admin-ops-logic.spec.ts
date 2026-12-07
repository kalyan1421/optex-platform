import {
  aggregateCancellationReasons,
  periodKey,
  pickBucket,
} from '../../src/modules/admin-ops/cancellation-analytics';
import { hiddenSectionsFor } from '../../src/modules/admin-ops/customer-360.service';
import {
  CUSTOMER_REASON_CODES,
  STAFF_REASON_CODES,
  resolveRequestReasonCode,
} from '../../src/modules/orders/cancellation-reasons';
import {
  bookingsPerSlot,
  generateSlots,
  normalizeDayBreaks,
  normalizeSlotMinutes,
  validateSlotSettings,
} from '../../src/modules/appointments/slot-schedule';

describe('slot schedule', () => {
  it('generates slots on the branch slot length, skipping every break', () => {
    expect(generateSlots('09:00', '11:00', [], 30)).toEqual(['09:00', '09:30', '10:00', '10:30']);
    expect(generateSlots('09:00', '11:00', [], 45)).toEqual(['09:00', '09:45']);
    expect(
      generateSlots(
        '09:00',
        '12:00',
        [
          ['09:30', '09:45'],
          ['11:00', '11:30'],
        ],
        15,
      ),
    ).toEqual(['09:00', '09:15', '09:45', '10:00', '10:15', '10:30', '10:45', '11:30', '11:45']);
  });

  it('reads both the legacy single break and the new array shape', () => {
    expect(normalizeDayBreaks(['13:00', '14:00'])).toEqual([['13:00', '14:00']]);
    expect(
      normalizeDayBreaks([
        ['10:00', '10:15'],
        ['13:00', '14:00'],
      ]),
    ).toHaveLength(2);
    expect(normalizeDayBreaks(null)).toEqual([]);
    expect(normalizeDayBreaks([['bad', '14:00']])).toEqual([]);
  });

  it('falls back to 30 minutes for an unknown slot length', () => {
    expect(normalizeSlotMinutes(15)).toBe(15);
    expect(normalizeSlotMinutes(17)).toBe(30);
    expect(normalizeSlotMinutes(null)).toBe(30);
  });

  it('counts bookings against the slot they fall inside', () => {
    const counts = bookingsPerSlot(['09:00', '10:00'], ['09:00', '09:30', '10:59', '11:00'], 60);
    expect(counts.get('09:00')).toBe(2);
    expect(counts.get('10:00')).toBe(1);
  });

  it('validates settings', () => {
    const ok = {
      slotMinutes: 30,
      capacity: 2,
      hours: { mon: ['09:00', '17:00'] as [string, string], sun: null },
      breaks: { mon: [['13:00', '14:00'] as [string, string]] },
    };
    expect(validateSlotSettings(ok)).toEqual([]);
    expect(validateSlotSettings({ ...ok, slotMinutes: 25 })).not.toEqual([]);
    expect(validateSlotSettings({ ...ok, capacity: 0 })).not.toEqual([]);
    expect(validateSlotSettings({ ...ok, hours: { mon: ['17:00', '09:00'] } }).join(' ')).toMatch(
      /opening before closing/,
    );
    expect(
      validateSlotSettings({ ...ok, breaks: { mon: [['08:00', '09:30']] } }).join(' '),
    ).toMatch(/outside opening hours/);
    expect(
      validateSlotSettings({
        ...ok,
        breaks: {
          mon: [
            ['12:00', '13:30'],
            ['13:00', '14:00'],
          ],
        },
      }).join(' '),
    ).toMatch(/overlap/);
    expect(
      validateSlotSettings({ ...ok, breaks: { sun: [['10:00', '11:00']] } }).join(' '),
    ).toMatch(/closed day/);
    expect(
      validateSlotSettings({
        ...ok,
        slotMinutes: 120,
        hours: { mon: ['09:00', '10:30'] },
        breaks: {},
      }).join(' '),
    ).toMatch(/no 120-minute slot/);
  });
});

describe('cancellation reasons (SPEC-06 R8)', () => {
  it('keeps staff-only and system codes away from customers', () => {
    expect(CUSTOMER_REASON_CODES).toContain('changed_mind');
    expect(CUSTOMER_REASON_CODES).not.toContain('suspected_fraud');
    expect(CUSTOMER_REASON_CODES).not.toContain('payment_expired');
    expect(STAFF_REASON_CODES).toContain('out_of_stock');
    expect(STAFF_REASON_CODES).not.toContain('payment_expired');
  });

  it('resolves a request to a code: own code, free text → other, nothing → null', () => {
    expect(resolveRequestReasonCode('changed_mind', 'x')).toBe('changed_mind');
    expect(resolveRequestReasonCode(null, 'too slow')).toBe('other');
    expect(resolveRequestReasonCode(null, '  ')).toBeNull();
    expect(resolveRequestReasonCode('bogus', null)).toBeNull();
  });

  it('picks a period bucket from the span and keys periods in Nairobi time', () => {
    expect(pickBucket('2026-11-01T00:00:00Z', '2026-11-30T00:00:00Z')).toBe('day');
    expect(pickBucket('2026-06-01T00:00:00Z', '2026-11-30T00:00:00Z')).toBe('week');
    expect(pickBucket('2026-01-01T00:00:00Z', '2026-12-01T00:00:00Z')).toBe('month');
    // 22:30Z on the 1st is 01:30 on the 2nd in Nairobi.
    expect(periodKey('2026-12-01T22:30:00Z', 'day')).toBe('2026-12-02');
    // 2026-12-03 is a Thursday → week of Monday 2026-11-30.
    expect(periodKey('2026-12-03T10:00:00Z', 'week')).toBe('2026-11-30');
    expect(periodKey('2026-12-03T10:00:00Z', 'month')).toBe('2026-12');
  });

  it('aggregates orders and requests by reason, source and period', () => {
    const report = aggregateCancellationReasons(
      [
        {
          cancel_reason_code: 'changed_mind',
          cancel_source: 'customer_request',
          cancelled_at: '2026-12-01T08:00:00Z',
        },
        {
          cancel_reason_code: 'changed_mind',
          cancel_source: 'customer_request',
          cancelled_at: '2026-12-02T08:00:00Z',
        },
        {
          cancel_reason_code: 'payment_expired',
          cancel_source: 'system',
          cancelled_at: '2026-12-02T09:00:00Z',
        },
        { cancel_reason_code: null, cancel_source: null, cancelled_at: '2026-12-02T10:00:00Z' },
      ],
      [
        {
          reason_code: 'changed_mind',
          reason: null,
          status: 'approved',
          created_at: '2026-12-01T07:00:00Z',
        },
        {
          reason_code: null,
          reason: 'frames too big',
          status: 'declined',
          created_at: '2026-12-01T07:00:00Z',
        },
      ],
      '2026-12-01T00:00:00Z',
      '2026-12-07T00:00:00Z',
    );
    expect(report.bucket).toBe('day');
    expect(report.totalCancelled).toBe(4);
    expect(report.totalRequests).toBe(2);
    expect(report.reasons[0]).toMatchObject({
      code: 'changed_mind',
      cancelled: 2,
      requested: 1,
      share: 0.5,
    });
    expect(report.reasons.find((r) => r.code === 'other')).toMatchObject({
      requested: 1,
      declined: 1,
      cancelled: 0,
    });
    expect(report.reasons.find((r) => r.code === 'unspecified')?.label).toBe('Not given');
    expect(report.bySource).toEqual({ customer_request: 2, admin: 0, system: 1, unknown: 1 });
    expect(report.periods).toEqual([
      { period: '2026-12-01', total: 1, byReason: { changed_mind: 1 } },
      {
        period: '2026-12-02',
        total: 3,
        byReason: { changed_mind: 1, payment_expired: 1, unspecified: 1 },
      },
    ]);
  });
});

describe('Customer 360 permission filtering', () => {
  it('hides finance (payments) without payments.read', () => {
    const hidden = hiddenSectionsFor(
      new Set(['customers.read', 'orders.read', 'appointments.read']),
    );
    expect(hidden).toContain('payments');
    expect(hidden).toContain('prescriptions');
    expect(hidden).not.toContain('orders');
    expect(hidden).not.toContain('appointments');
  });

  it('shows everything to a role holding every section permission', () => {
    expect(
      hiddenSectionsFor(
        new Set([
          'orders.read',
          'payments.read',
          'appointments.read',
          'prescriptions.read',
          'eye_records.read',
          'reviews.moderate',
        ]),
      ),
    ).toEqual([]);
  });
});
