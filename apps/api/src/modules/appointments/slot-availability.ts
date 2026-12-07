/**
 * Slot availability with consultation durations (0082 `consultation_types`).
 *
 * The branch grid (`generateSlots`, 0072) offers start times every
 * `slotMinutes`. A booking occupies every grid slot its own duration overlaps,
 * so a 45-minute contact lens fitting at 09:00 on a 30-minute grid takes both
 * 09:00 and 09:30. A booking without a consultation type lasts one slot.
 *
 * A candidate start `t` for a visit of duration D (never less than one slot)
 * is free only when:
 *   1. `t` is on the grid and `[t, t + D)` ends by closing time and overlaps
 *      no break;
 *   2. `[t, t + D)` overlaps no closure window (0087);
 *   3. every grid slot that `[t, t + D)` overlaps has fewer than `capacity`
 *      bookings overlapping it;
 *   4. an optometrist works the whole of `[t, t + D)` and is not on leave
 *      (0083) — and when one was picked, it is that optometrist, and none of
 *      their bookings overlaps `[t, t + D)`.
 *
 * Pure (no Nest, no Supabase) so the rules are unit-tested directly.
 */
import { closureForSlot, type ClosureLike } from './closures';
import {
  doctorsWorkingSlot,
  onLeave,
  type DoctorLeave,
  type DoctorShift,
} from './doctor-availability';
import { generateSlots, minutesOf, type Weekday, type Window } from './slot-schedule';

export interface BookingInterval {
  /** Nairobi `HH:MM` start. */
  start: string;
  /** The booking's consultation type duration; null = one slot. */
  durationMinutes: number | null;
  optometristId: string | null;
}

export interface SlotAvailabilityInput {
  /** That weekday's opening window. */
  open: string;
  close: string;
  breaks: Window[];
  closures: ClosureLike[];
  slotMinutes: number;
  capacity: number;
  /** Duration of the consultation type being booked; null = one slot. */
  durationMinutes?: number | null;
  /** YYYY-MM-DD (Nairobi). */
  date: string;
  weekday: Weekday;
  /** Every schedule row of the branch; none = no optometrist rule. */
  shifts: DoctorShift[];
  leave: DoctorLeave[];
  /** The optometrist asked for; null/undefined = any available. */
  optometristId?: string | null;
  /** The day's non-cancelled bookings (excluding the one being moved). */
  bookings: BookingInterval[];
}

export type SlotVerdict =
  | { ok: true }
  | { ok: false; reason: 'not_a_slot' }
  | { ok: false; reason: 'closed'; closure: ClosureLike }
  | { ok: false; reason: 'full' }
  | { ok: false; reason: 'no_optometrist' };

/** A duration in minutes, or the slot length when unset or not positive. */
export function effectiveDuration(durationMinutes: number | null | undefined, slotMinutes: number) {
  return typeof durationMinutes === 'number' && durationMinutes > 0 ? durationMinutes : slotMinutes;
}

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) =>
  aStart < bEnd && aEnd > bStart;

/** Grid slot starts (minutes) whose `[g, g + slot)` overlaps `[from, to)`. */
function overlappedGridSlots(
  open: number,
  slotMinutes: number,
  from: number,
  to: number,
): number[] {
  const out: number[] = [];
  const first = open + Math.floor((from - open) / slotMinutes) * slotMinutes;
  for (let g = first; g < to; g += slotMinutes) {
    if (overlaps(g, g + slotMinutes, from, to)) out.push(g);
  }
  return out;
}

function bookingRange(b: BookingInterval, slotMinutes: number): [number, number] {
  const s = minutesOf(b.start);
  return [s, s + effectiveDuration(b.durationMinutes, slotMinutes)];
}

/** Whether a visit of the input's duration can start at `time`, and if not, the first rule it breaks. */
export function checkSlot(input: SlotAvailabilityInput, time: string): SlotVerdict {
  const { open, close, breaks, slotMinutes } = input;
  // A visit shorter than the grid still takes its whole slot.
  const span = Math.max(effectiveDuration(input.durationMinutes, slotMinutes), slotMinutes);
  const s = minutesOf(time);
  const e = s + span;

  // 1. On the grid, inside opening hours and clear of breaks for the whole visit.
  if (!generateSlots(open, close, breaks, slotMinutes).includes(time)) {
    return { ok: false, reason: 'not_a_slot' };
  }
  if (e > minutesOf(close)) return { ok: false, reason: 'not_a_slot' };
  if (breaks.some(([bs, be]) => overlaps(s, e, minutesOf(bs), minutesOf(be)))) {
    return { ok: false, reason: 'not_a_slot' };
  }

  // 2. Closures over the whole visit.
  const closure = closureForSlot(time, span, input.closures);
  if (closure) return { ok: false, reason: 'closed', closure };

  // 3. Capacity in every grid slot the visit overlaps.
  const ranges = input.bookings.map((b) => bookingRange(b, slotMinutes));
  for (const g of overlappedGridSlots(minutesOf(open), slotMinutes, s, e)) {
    const taken = ranges.filter(([bs, be]) => overlaps(bs, be, g, g + slotMinutes)).length;
    if (taken >= input.capacity) return { ok: false, reason: 'full' };
  }

  // 4. Optometrists across the whole visit.
  const { shifts, leave, date, weekday } = input;
  const picked = input.optometristId ?? null;
  if (!picked) {
    if (
      shifts.length > 0 &&
      doctorsWorkingSlot(shifts, leave, date, weekday, time, span).length === 0
    ) {
      return { ok: false, reason: 'no_optometrist' };
    }
    return { ok: true };
  }
  if (onLeave(leave, picked, date)) return { ok: false, reason: 'no_optometrist' };
  const busy = input.bookings.some((b) => {
    if (b.optometristId !== picked) return false;
    const [bs, be] = bookingRange(b, slotMinutes);
    return overlaps(bs, be, s, e);
  });
  if (busy) return { ok: false, reason: 'no_optometrist' };
  if (shifts.length > 0) {
    const own = shifts.filter((sh) => sh.optometristId === picked);
    if (doctorsWorkingSlot(own, leave, date, weekday, time, span).length === 0) {
      return { ok: false, reason: 'no_optometrist' };
    }
  }
  return { ok: true };
}

/** Every grid start `checkSlot` accepts, in order. */
export function availableSlots(input: SlotAvailabilityInput): string[] {
  return generateSlots(input.open, input.close, input.breaks, input.slotMinutes).filter(
    (t) => checkSlot(input, t).ok,
  );
}
