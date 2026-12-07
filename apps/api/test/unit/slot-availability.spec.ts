import {
  availableSlots,
  checkSlot,
  type SlotAvailabilityInput,
} from '../../src/modules/appointments/slot-availability';

/**
 * Consultation types longer than the branch slot (0082) must occupy every grid
 * slot they overlap. Before this, a 45-minute contact lens fitting at 09:00 on
 * a 30-minute grid blocked only 09:00 and left 09:30 bookable.
 */
const base: SlotAvailabilityInput = {
  open: '09:00',
  close: '12:00',
  breaks: [],
  closures: [],
  slotMinutes: 30,
  capacity: 1,
  durationMinutes: null,
  date: '2027-03-01',
  weekday: 'mon',
  shifts: [],
  leave: [],
  optometristId: null,
  bookings: [],
};

describe('existing long bookings', () => {
  it('a 45-minute booking at 09:00 blocks 09:00 and 09:30 (capacity 1)', () => {
    const input = {
      ...base,
      bookings: [{ start: '09:00', durationMinutes: 45, optometristId: null }],
    };
    expect(availableSlots(input)).toEqual(['10:00', '10:30', '11:00', '11:30']);
    expect(checkSlot(input, '09:30')).toEqual({ ok: false, reason: 'full' });
  });

  it('a booking with no type uses the slot length and blocks only its own slot', () => {
    const input = {
      ...base,
      bookings: [{ start: '09:00', durationMinutes: null, optometristId: null }],
    };
    expect(availableSlots(input)).toEqual(['09:30', '10:00', '10:30', '11:00', '11:30']);
  });

  it('with capacity 2, the overlapped slot still has room for one more', () => {
    const input = {
      ...base,
      capacity: 2,
      bookings: [
        { start: '09:00', durationMinutes: 45, optometristId: null },
        { start: '09:30', durationMinutes: null, optometristId: null },
      ],
    };
    expect(checkSlot(input, '09:00')).toEqual({ ok: true });
    expect(checkSlot(input, '09:30')).toEqual({ ok: false, reason: 'full' });
  });

  it('blocks the picked optometrist for the whole duration, but not another one', () => {
    const shifts = ['a', 'b'].map((id) => ({
      optometristId: id,
      weekday: 'mon' as const,
      start: '09:00',
      end: '12:00',
    }));
    const input = {
      ...base,
      capacity: 5,
      shifts,
      bookings: [{ start: '09:00', durationMinutes: 45, optometristId: 'a' }],
    };
    expect(checkSlot({ ...input, optometristId: 'a' }, '09:30')).toEqual({
      ok: false,
      reason: 'no_optometrist',
    });
    expect(checkSlot({ ...input, optometristId: 'b' }, '09:30')).toEqual({ ok: true });
    expect(checkSlot({ ...input, optometristId: 'a' }, '10:00')).toEqual({ ok: true });
  });
});

describe('booking a long consultation', () => {
  it('needs every overlapped slot to have capacity', () => {
    const input = {
      ...base,
      durationMinutes: 45,
      bookings: [{ start: '09:30', durationMinutes: null, optometristId: null }],
    };
    // 09:00 + 45 min runs into the booked 09:30 slot.
    expect(checkSlot(input, '09:00')).toEqual({ ok: false, reason: 'full' });
    expect(availableSlots(input)).toEqual(['10:00', '10:30', '11:00']);
  });

  it('must finish by closing time', () => {
    const input = { ...base, durationMinutes: 45 };
    expect(availableSlots(input)).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00']);
    expect(checkSlot(input, '11:30')).toEqual({ ok: false, reason: 'not_a_slot' });
  });

  it('must not run into a break', () => {
    const input = {
      ...base,
      breaks: [['10:30', '11:00']] as [string, string][],
      durationMinutes: 45,
    };
    // 10:00 is a grid slot (ends 10:30) but a 45-minute visit would end 10:45.
    expect(checkSlot(input, '10:00')).toEqual({ ok: false, reason: 'not_a_slot' });
    expect(availableSlots(input)).toEqual(['09:00', '09:30', '11:00']);
  });

  it('must not run into a closure window', () => {
    const closure = {
      branch_id: null,
      start_time: '10:00:00',
      end_time: '12:00:00',
      reason: 'Staff training',
    };
    const input = { ...base, closures: [closure], durationMinutes: 45 };
    expect(checkSlot(input, '09:30')).toEqual({ ok: false, reason: 'closed', closure });
    expect(availableSlots(input)).toEqual(['09:00']);
  });

  it('needs an optometrist working across the whole interval', () => {
    const input = {
      ...base,
      durationMinutes: 45,
      shifts: [{ optometristId: 'a', weekday: 'mon' as const, start: '09:00', end: '10:00' }],
    };
    expect(checkSlot(input, '09:00')).toEqual({ ok: true });
    // 09:30–10:15 runs past the end of the only shift.
    expect(checkSlot(input, '09:30')).toEqual({ ok: false, reason: 'no_optometrist' });
  });

  it('a short type still takes its whole grid slot', () => {
    const input = { ...base, durationMinutes: 15 };
    expect(availableSlots(input)).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00', '11:30']);
    expect(checkSlot(input, '09:15')).toEqual({ ok: false, reason: 'not_a_slot' });
  });
});
