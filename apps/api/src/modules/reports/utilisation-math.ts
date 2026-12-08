/**
 * Clinic utilisation arithmetic (SPEC-12 C). Pure, so it is unit-tested
 * directly (test/unit/branch-pnl.spec.ts).
 *
 * Slot supply reuses the booking rules in
 * `appointments/slot-availability.ts` (`checkSlot`): a slot counts as
 * available when a one-slot visit could be booked there on an empty diary —
 * inside opening hours, clear of breaks and closures (0087), and, when the
 * branch has optometrist schedules (0083), worked by the optometrist who is
 * not on leave. Existing bookings are left out on purpose: supply is what
 * could have been sold, not what was still free.
 *
 *   * per optometrist: grid slots that optometrist could have taken;
 *   * per branch: grid slots × branch capacity (bookings per slot).
 *
 * Demand is counted in slots too: a booking takes every grid slot its
 * consultation type's duration overlaps (a 45-minute visit on a 30-minute
 * grid takes 2). Utilisation % = booked slots ÷ available slots.
 * No-show % = no-shows ÷ (completed + no-shows): visits still in the future,
 * or not yet closed, are not counted as missed.
 */
import type { ClosureLike } from '../appointments/closures';
import type { DoctorLeave, DoctorShift } from '../appointments/doctor-availability';
import { checkSlot, effectiveDuration } from '../appointments/slot-availability';
import { generateSlots, WEEKDAYS, type Weekday, type Window } from '../appointments/slot-schedule';
import { pct } from './pnl-math';

export interface BranchDayInput {
  /** YYYY-MM-DD */
  date: string;
  /** That weekday's opening window, or null when closed. */
  hours: Window | null;
  breaks: Window[];
  closures: ClosureLike[];
  slotMinutes: number;
  capacity: number;
  shifts: DoctorShift[];
  leave: DoctorLeave[];
  /** Optometrists to count supply for. */
  optometristIds: string[];
}

export interface DaySupply {
  /** Bookable grid slots × capacity. */
  branchSlots: number;
  /** Optometrist id → bookable grid slots. */
  byOptometrist: Map<string, number>;
}

/** Weekday key of a `YYYY-MM-DD` date. */
export function weekdayOf(date: string): Weekday {
  const js = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return WEEKDAYS[(js + 6) % 7];
}

/** Bookable slot supply for one branch on one day. */
export function daySupply(input: BranchDayInput): DaySupply {
  const byOptometrist = new Map<string, number>();
  for (const id of input.optometristIds) byOptometrist.set(id, 0);
  if (!input.hours) return { branchSlots: 0, byOptometrist };

  const [open, close] = input.hours;
  const weekday = weekdayOf(input.date);
  const base = {
    open,
    close,
    breaks: input.breaks,
    closures: input.closures,
    slotMinutes: input.slotMinutes,
    capacity: input.capacity,
    durationMinutes: null,
    date: input.date,
    weekday,
    shifts: input.shifts,
    leave: input.leave,
    bookings: [],
  };
  let branchSlots = 0;
  for (const t of generateSlots(open, close, input.breaks, input.slotMinutes)) {
    if (checkSlot({ ...base, optometristId: null }, t).ok) branchSlots += input.capacity;
    for (const id of input.optometristIds) {
      if (checkSlot({ ...base, optometristId: id }, t).ok) {
        byOptometrist.set(id, (byOptometrist.get(id) ?? 0) + 1);
      }
    }
  }
  return { branchSlots, byOptometrist };
}

/** Grid slots a booking takes: its duration (min one slot) over the slot length, rounded up. */
export function slotsTaken(durationMinutes: number | null, slotMinutes: number): number {
  return Math.max(1, Math.ceil(effectiveDuration(durationMinutes, slotMinutes) / slotMinutes));
}

export interface UtilisationCounts {
  availableSlots: number | null;
  booked: number;
  bookedSlots: number;
  completed: number;
  noShow: number;
}

/** Utilisation % (booked slots ÷ available) and no-show % for a row. */
export function utilisationRates(c: UtilisationCounts) {
  return {
    utilisationPct: c.availableSlots === null ? null : pct(c.bookedSlots, c.availableSlots),
    noShowPct: pct(c.noShow, c.completed + c.noShow),
  };
}
