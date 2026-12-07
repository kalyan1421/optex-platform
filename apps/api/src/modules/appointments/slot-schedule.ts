/**
 * Pure slot-schedule logic (wave 3, admin-ops): the per-branch slot length,
 * multiple breaks per day, and validation of the admin-edited settings.
 * Kept free of Nest/Supabase so it is unit-testable directly.
 */

/** Allowed slot lengths — mirrors `branches_slot_minutes_check` (migration 0072). */
export const SLOT_MINUTE_OPTIONS = [10, 15, 20, 30, 45, 60, 90, 120] as const;
export const DEFAULT_SLOT_MINUTES = 30;
export const MAX_CAPACITY = 50;
export const MAX_BREAKS_PER_DAY = 4;

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export type Window = [string, string];
export type WeeklyHours = Record<Weekday, Window | null>;
export type WeeklyBreaks = Record<Weekday, Window[]>;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isHhMm(v: unknown): v is string {
  return typeof v === 'string' && HHMM.test(v);
}

export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function hhmmOf(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

function isWindow(v: unknown): v is Window {
  return Array.isArray(v) && v.length === 2 && isHhMm(v[0]) && isHhMm(v[1]);
}

/**
 * A day's breaks as stored: null/undefined, one legacy `[s,e]` window (0015),
 * or an array of windows (0072). Anything malformed is dropped.
 */
export function normalizeDayBreaks(value: unknown): Window[] {
  if (!value) return [];
  if (isWindow(value)) return [value];
  if (Array.isArray(value)) return value.filter(isWindow);
  return [];
}

export function normalizeSlotMinutes(value: unknown): number {
  const n = Number(value);
  return (SLOT_MINUTE_OPTIONS as readonly number[]).includes(n) ? n : DEFAULT_SLOT_MINUTES;
}

/**
 * `HH:MM` slot starts from `open` up to the last slot that ends by `close`,
 * stepping by `slotMinutes`. A slot overlapping any break at all is dropped;
 * one starting exactly when a break ends is kept.
 */
export function generateSlots(
  open: string,
  close: string,
  breaks: Window[],
  slotMinutes: number = DEFAULT_SLOT_MINUTES,
): string[] {
  const start = minutesOf(open);
  const end = minutesOf(close);
  const ranges = breaks.map(([s, e]) => [minutesOf(s), minutesOf(e)] as const);
  const slots: string[] = [];
  for (let m = start; m + slotMinutes <= end; m += slotMinutes) {
    if (ranges.some(([bs, be]) => m < be && m + slotMinutes > bs)) continue;
    slots.push(hhmmOf(m));
  }
  return slots;
}

/**
 * Bookings per candidate slot. A booking counts against the slot whose
 * `[start, start + slotMinutes)` contains its start time, so bookings made on
 * an older, finer grid still consume the slot they fall in after the slot
 * length changes.
 */
export function bookingsPerSlot(
  candidates: string[],
  bookingStarts: string[],
  slotMinutes: number,
): Map<string, number> {
  const counts = new Map<string, number>();
  const starts = candidates.map(minutesOf);
  for (const b of bookingStarts) {
    const bm = minutesOf(b);
    const idx = starts.findIndex((s) => bm >= s && bm < s + slotMinutes);
    if (idx === -1) continue;
    const key = candidates[idx];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export interface SlotSettingsInput {
  slotMinutes: number;
  capacity: number;
  hours: Partial<Record<Weekday, Window | null>>;
  breaks?: Partial<Record<Weekday, Window[] | null>>;
}

/**
 * Validates admin-edited settings. Returns a list of human-readable problems
 * (empty = valid). Checked: slot length is an allowed value, capacity 1..50,
 * every window is HH:MM with start < end, breaks sit inside that day's hours,
 * do not overlap each other, and an open day offers at least one slot.
 */
export function validateSlotSettings(input: SlotSettingsInput): string[] {
  const problems: string[] = [];
  if (!(SLOT_MINUTE_OPTIONS as readonly number[]).includes(input.slotMinutes)) {
    problems.push(`slotMinutes must be one of ${SLOT_MINUTE_OPTIONS.join(', ')}`);
  }
  if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > MAX_CAPACITY) {
    problems.push(`capacity must be a whole number from 1 to ${MAX_CAPACITY}`);
  }
  for (const day of WEEKDAYS) {
    const hours = input.hours[day] ?? null;
    const breaks = input.breaks?.[day] ?? [];
    if (hours !== null) {
      if (!isWindow(hours) || minutesOf(hours[0]) >= minutesOf(hours[1])) {
        problems.push(`${day}: opening hours must be HH:MM with opening before closing`);
        continue;
      }
    }
    if (breaks.length > MAX_BREAKS_PER_DAY) {
      problems.push(`${day}: at most ${MAX_BREAKS_PER_DAY} breaks`);
      continue;
    }
    if (breaks.length > 0 && hours === null) {
      problems.push(`${day}: breaks set on a closed day`);
      continue;
    }
    const sorted = [...breaks].sort((a, b) => minutesOf(a[0]) - minutesOf(b[0]));
    let prevEnd = -1;
    let bad = false;
    for (const brk of sorted) {
      if (!isWindow(brk) || minutesOf(brk[0]) >= minutesOf(brk[1])) {
        problems.push(`${day}: each break must be HH:MM with start before end`);
        bad = true;
        break;
      }
      if (
        hours &&
        (minutesOf(brk[0]) < minutesOf(hours[0]) || minutesOf(brk[1]) > minutesOf(hours[1]))
      ) {
        problems.push(`${day}: break ${brk[0]}–${brk[1]} is outside opening hours`);
        bad = true;
        break;
      }
      if (minutesOf(brk[0]) < prevEnd) {
        problems.push(`${day}: breaks overlap`);
        bad = true;
        break;
      }
      prevEnd = minutesOf(brk[1]);
    }
    if (
      !bad &&
      hours &&
      problems.length === 0 &&
      generateSlots(hours[0], hours[1], sorted, input.slotMinutes).length === 0
    ) {
      problems.push(
        `${day}: no ${input.slotMinutes}-minute slot fits the opening hours and breaks`,
      );
    }
  }
  return problems;
}
