import {
  applyClosures,
  closureForSlot,
  hhmm,
  type ClosureLike,
} from '../../src/modules/appointments/closures';
import { nairobiToday } from '../../src/modules/appointments/closures.service';
import { generateSlots } from '../../src/modules/appointments/slot-schedule';

/** Wave 4 (migration 0087): public holidays and closures remove slots. */
const BRANCH = '11111111-1111-1111-1111-111111111111';
const day = generateSlots('09:00', '12:00', [], 30); // 09:00 … 11:30

const allDay = (reason: string, branch: string | null = null): ClosureLike => ({
  branch_id: branch,
  start_time: null,
  end_time: null,
  reason,
});
const window = (start: string, end: string, reason: string): ClosureLike => ({
  branch_id: BRANCH,
  start_time: start,
  end_time: end,
  reason,
});

describe('applyClosures', () => {
  it('leaves the slots untouched when there is no closure', () => {
    expect(applyClosures(day, 30, [])).toEqual({ slots: day, closedReason: null, closures: [] });
  });

  it('an all-day (all-branch) closure removes every slot and reports its reason', () => {
    const out = applyClosures(day, 30, [allDay('Jamhuri Day')]);
    expect(out.slots).toEqual([]);
    expect(out.closedReason).toBe('Jamhuri Day');
    expect(out.closures).toEqual([
      { reason: 'Jamhuri Day', start: null, end: null, allBranches: true },
    ]);
  });

  it('an all-day closure wins over a partial one', () => {
    const out = applyClosures(day, 30, [
      window('10:00:00', '11:00:00', 'Training'),
      allDay('Stocktake', BRANCH),
    ]);
    expect(out.slots).toEqual([]);
    expect(out.closedReason).toBe('Stocktake');
  });

  it('a window removes only overlapping slots (Postgres HH:MM:SS times)', () => {
    const out = applyClosures(day, 30, [window('10:00:00', '11:00:00', 'Staff meeting')]);
    expect(out.slots).toEqual(['09:00', '09:30', '11:00', '11:30']);
    expect(out.closedReason).toBeNull();
    expect(out.closures[0]).toEqual({
      reason: 'Staff meeting',
      start: '10:00',
      end: '11:00',
      allBranches: false,
    });
  });

  it('a window that starts mid-slot still removes that slot', () => {
    expect(applyClosures(day, 30, [window('09:45', '10:15', 'x')]).slots).toEqual([
      '09:00',
      '10:30',
      '11:00',
      '11:30',
    ]);
  });

  it('windows covering the whole day report the reason', () => {
    const out = applyClosures(day, 30, [window('08:00', '13:00', 'Power outage')]);
    expect(out.slots).toEqual([]);
    expect(out.closedReason).toBe('Power outage');
  });

  it('does not invent a reason for a day that had no slots to begin with', () => {
    expect(applyClosures([], 30, [window('10:00', '11:00', 'x')]).closedReason).toBeNull();
  });
});

describe('closureForSlot', () => {
  it('blocks a slot overlapping the window and frees the one starting at its end', () => {
    const c = [window('14:00', '15:00', 'Training')];
    expect(closureForSlot('13:30', 30, c)).toBeNull();
    expect(closureForSlot('13:45', 30, c)?.reason).toBe('Training');
    expect(closureForSlot('14:30', 30, c)?.reason).toBe('Training');
    expect(closureForSlot('15:00', 30, c)).toBeNull();
  });

  it('an all-day closure blocks every time', () => {
    expect(closureForSlot('09:00', 30, [allDay('Christmas Day')])?.reason).toBe('Christmas Day');
  });
});

describe('helpers', () => {
  it('hhmm trims seconds and keeps null', () => {
    expect(hhmm('14:00:00')).toBe('14:00');
    expect(hhmm(null)).toBeNull();
  });

  it('nairobiToday is UTC+3', () => {
    expect(nairobiToday(new Date('2026-12-24T20:59:00Z'))).toBe('2026-12-24');
    expect(nairobiToday(new Date('2026-12-24T21:00:00Z'))).toBe('2026-12-25');
  });
});
