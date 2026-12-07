/**
 * Optometrist availability (R5 clinic follow-ups, migration 0083). Pure, so
 * the slot rules are unit-testable without a database.
 *
 * Rules, applied on top of the branch hours / breaks / capacity rule:
 *   * A branch with no optometrist schedule rows at all keeps today's
 *     behaviour: every branch-hours slot stays (returns the input unchanged).
 *   * Otherwise a slot is kept only when at least one optometrist works the
 *     WHOLE slot that weekday and is not on leave that date.
 *   * When the customer picked an optometrist, the slot must be worked by that
 *     optometrist, who must not be on leave and not already booked in it.
 *     (A picked optometrist at a branch with no schedules is only checked for
 *     leave and double booking.)
 */
import { minutesOf, type Weekday } from './slot-schedule';

export interface DoctorShift {
  optometristId: string;
  weekday: Weekday;
  /** HH:MM */
  start: string;
  /** HH:MM */
  end: string;
}

export interface DoctorLeave {
  optometristId: string;
  /** YYYY-MM-DD, inclusive */
  startDate: string;
  /** YYYY-MM-DD, inclusive */
  endDate: string;
}

export interface DoctorFilterInput {
  /** Candidate `HH:MM` slot starts (already within branch hours/breaks). */
  candidates: string[];
  slotMinutes: number;
  /** YYYY-MM-DD (Nairobi) */
  date: string;
  weekday: Weekday;
  /** Every schedule row of the branch (all weekdays). */
  shifts: DoctorShift[];
  leave: DoctorLeave[];
  /** The optometrist the customer picked; undefined/null = any available. */
  optometristId?: string | null;
  /** Slot start → optometrist ids already booked in that slot. */
  bookedByDoctor?: Map<string, Set<string>>;
}

export function onLeave(leave: DoctorLeave[], optometristId: string, date: string): boolean {
  return leave.some(
    (l) => l.optometristId === optometristId && l.startDate <= date && date <= l.endDate,
  );
}

/** Ids of the optometrists who work the whole slot `[start, start+slotMinutes)` and are not on leave. */
export function doctorsWorkingSlot(
  shifts: DoctorShift[],
  leave: DoctorLeave[],
  date: string,
  weekday: Weekday,
  start: string,
  slotMinutes: number,
): string[] {
  const s = minutesOf(start);
  const e = s + slotMinutes;
  const ids = new Set<string>();
  for (const shift of shifts) {
    if (shift.weekday !== weekday) continue;
    if (minutesOf(shift.start) <= s && e <= minutesOf(shift.end)) ids.add(shift.optometristId);
  }
  return [...ids].filter((id) => !onLeave(leave, id, date));
}

/** The candidate slots the optometrist rules allow (see the module comment). */
export function filterSlotsByDoctors(input: DoctorFilterInput): string[] {
  const { candidates, slotMinutes, date, weekday, shifts, leave, optometristId } = input;
  const booked = input.bookedByDoctor ?? new Map<string, Set<string>>();
  const hasSchedules = shifts.length > 0;

  if (!optometristId) {
    if (!hasSchedules) return candidates;
    return candidates.filter(
      (t) => doctorsWorkingSlot(shifts, leave, date, weekday, t, slotMinutes).length > 0,
    );
  }

  if (onLeave(leave, optometristId, date)) return [];
  const ownShifts = shifts.filter((s) => s.optometristId === optometristId);
  return candidates.filter((t) => {
    if (booked.get(t)?.has(optometristId)) return false;
    if (!hasSchedules) return true;
    return doctorsWorkingSlot(ownShifts, leave, date, weekday, t, slotMinutes).length > 0;
  });
}

/**
 * Groups bookings (slot-start + optometrist) by the candidate slot they fall
 * in — same bucketing as `bookingsPerSlot`, so an off-grid booking still
 * occupies the slot that contains it.
 */
export function bookedDoctorsPerSlot(
  candidates: string[],
  bookings: { start: string; optometristId: string | null }[],
  slotMinutes: number,
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const starts = candidates.map(minutesOf);
  for (const b of bookings) {
    if (!b.optometristId) continue;
    const bm = minutesOf(b.start);
    const idx = starts.findIndex((s) => bm >= s && bm < s + slotMinutes);
    if (idx === -1) continue;
    const key = candidates[idx];
    if (!out.has(key)) out.set(key, new Set());
    out.get(key)!.add(b.optometristId);
  }
  return out;
}
