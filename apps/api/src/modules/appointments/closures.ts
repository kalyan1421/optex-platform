/**
 * Pure closure logic (wave 4, migration 0087): public holidays and one-off
 * closures applied on top of a branch's weekly slot grid. Free of Nest and
 * Supabase so it is unit-testable directly.
 */
import { minutesOf } from './slot-schedule';

/** A `branch_closures` row as read by the API (times may carry seconds). */
export interface ClosureLike {
  branch_id: string | null;
  start_time: string | null;
  end_time: string | null;
  reason: string;
}

/** A closure as returned to clients: `start`/`end` null = all day. */
export interface AppliedClosure {
  reason: string;
  start: string | null;
  end: string | null;
  /** True when it applies to every branch (public holiday). */
  allBranches: boolean;
}

export interface ClosureOutcome {
  /** Candidate slots minus any that overlap a closure. */
  slots: string[];
  /**
   * Set when the closures leave no slot that day (all-day closure, or windows
   * that cover every slot): the reason to show, e.g. "Closed: Jamhuri Day".
   */
  closedReason: string | null;
  closures: AppliedClosure[];
}

/** `HH:MM:SS` (Postgres `time`) or `HH:MM` → `HH:MM`. */
export function hhmm(t: string | null): string | null {
  return t ? t.slice(0, 5) : null;
}

export function toAppliedClosure(c: ClosureLike): AppliedClosure {
  return {
    reason: c.reason,
    start: hhmm(c.start_time),
    end: hhmm(c.end_time),
    allBranches: c.branch_id === null,
  };
}

function isAllDay(c: ClosureLike): boolean {
  return !c.start_time || !c.end_time;
}

/**
 * The closure that blocks a slot starting at `time` lasting `slotMinutes`, or
 * null. A slot is blocked when it overlaps the window at all; one starting
 * exactly when the window ends is free (same rule as breaks).
 */
export function closureForSlot(
  time: string,
  slotMinutes: number,
  closures: ClosureLike[],
): ClosureLike | null {
  const s = minutesOf(time);
  const e = s + slotMinutes;
  for (const c of closures) {
    if (isAllDay(c)) return c;
    const cs = minutesOf(hhmm(c.start_time)!);
    const ce = minutesOf(hhmm(c.end_time)!);
    if (s < ce && e > cs) return c;
  }
  return null;
}

/**
 * Applies a date's closures (all-branch and branch-specific alike) to its
 * candidate slots. An all-day closure always wins and its reason is reported.
 */
export function applyClosures(
  candidates: string[],
  slotMinutes: number,
  closures: ClosureLike[],
): ClosureOutcome {
  const applied = closures.map(toAppliedClosure);
  if (closures.length === 0) return { slots: candidates, closedReason: null, closures: [] };

  const allDay = closures.find(isAllDay);
  if (allDay) return { slots: [], closedReason: allDay.reason, closures: applied };

  const slots = candidates.filter((t) => closureForSlot(t, slotMinutes, closures) === null);
  const closedReason =
    candidates.length > 0 && slots.length === 0
      ? (closureForSlot(candidates[0], slotMinutes, closures)?.reason ?? closures[0].reason)
      : null;
  return { slots, closedReason, closures: applied };
}
