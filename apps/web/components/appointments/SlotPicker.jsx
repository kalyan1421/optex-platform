'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';

/**
 * The booking slot picker, shared by the booking wizard (`/appointments`) and
 * the profile's Reschedule dialog (SPEC-12 D).
 *
 * The slot grid always comes from `GET /appointments/slots`: the server
 * derives it from the branch's opening hours for that weekday, minus breaks,
 * closures and times already taken. Never generate candidate slots on the
 * client — the server is the only thing that knows a branch's hours or what
 * is already booked.
 */

/** A 24h `HH:MM` slot as a 12-hour label. */
export function formatSlotLabel(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h < 12 ? 'AM' : 'PM';
  const displayH = h > 12 ? h - 12 : h === 0 ? 12 : h;
  return `${displayH}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** Today in Nairobi as `YYYY-MM-DD` (the date input's `min`). */
export function todayString() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

const NO_SLOTS = [];
const NO_ANSWER = { key: '', slots: NO_SLOTS, error: '', closedReason: '' };

/**
 * Live availability for a branch and date. The answer is kept with the question
 * it belongs to, so times of another date are never offered while new ones
 * load. `refresh()` reads the current date again (the "Try again" button, or
 * after a failed booking) and resolves with the new slot list, or null.
 */
export function useAvailableSlots({ branchId, date, optometristId, consultationTypeId }) {
  const key =
    branchId && date
      ? [branchId, date, optometristId ?? '', consultationTypeId ?? ''].join('|')
      : '';
  const [answer, setAnswer] = useState(NO_ANSWER);
  const [reading, setReading] = useState(false);
  const wanted = useRef(key);

  const refresh = useCallback(async () => {
    if (!key) return [];
    setReading(true);
    try {
      const res = await api.appointments.slots({
        branchId,
        date,
        optometristId: optometristId || undefined,
        consultationTypeId: consultationTypeId || undefined,
      });
      const slots = res?.slots ?? [];
      if (wanted.current === key) {
        setAnswer({ key, slots, error: '', closedReason: res?.closedReason ?? '' });
      }
      return slots;
    } catch (err) {
      console.error('slots lookup failed:', err);
      if (wanted.current === key) {
        // Times already on screen stay when only the second look failed.
        setAnswer((last) =>
          last.key === key && !last.error
            ? last
            : { ...NO_ANSWER, key, error: 'Could not load available times.' },
        );
      }
      return null;
    } finally {
      if (wanted.current === key) setReading(false);
    }
  }, [key, branchId, date, optometristId, consultationTypeId]);

  useEffect(() => {
    wanted.current = key;
    setReading(false);
    if (key) void refresh();
  }, [key, refresh]);

  const { slots, error, closedReason } = answer.key === key ? answer : NO_ANSWER;
  return {
    slots,
    error,
    closedReason,
    loading: key !== '' && (reading || answer.key !== key),
    refresh,
  };
}

const FIELD =
  'focus:border-brand-blue w-full rounded-xl border border-transparent bg-[#f3f4f6] px-4 py-3 text-[14px] text-gray-800 outline-none transition-colors focus:bg-white';

/**
 * Date + time fields. `availability` is the `useAvailableSlots` result for
 * the same branch and date. The caller owns `date` and `time`, and should
 * clear `time` when it is no longer in `availability.slots`.
 */
export default function SlotPicker({
  idPrefix = 'appointment',
  date,
  onDateChange,
  time,
  onTimeChange,
  availability,
  dateLabel = 'Preferred Date',
  timeLabel = 'Available Time',
}) {
  const { slots, loading, error, closedReason, refresh } = availability;
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div>
        <label
          htmlFor={`${idPrefix}-date`}
          className="text-brand-blue mb-1.5 block text-[13px] font-medium"
        >
          {dateLabel}
        </label>
        <input
          id={`${idPrefix}-date`}
          type="date"
          min={todayString()}
          value={date}
          onChange={(e) => onDateChange(e.target.value)}
          className={FIELD}
        />
      </div>
      <div>
        <label
          htmlFor={`${idPrefix}-time`}
          className="text-brand-blue mb-1.5 block text-[13px] font-medium"
        >
          {timeLabel}
        </label>
        <select
          id={`${idPrefix}-time`}
          value={time}
          onChange={(e) => onTimeChange(e.target.value)}
          disabled={!date || loading || slots.length === 0}
          className={`${FIELD} disabled:cursor-not-allowed disabled:opacity-60`}
        >
          {!date && <option value="">Select a date first</option>}
          {date && loading && <option value="">Loading available times…</option>}
          {date && !loading && slots.length === 0 && (
            <option value="">
              {error ? 'Times could not be loaded' : 'No times available on this date'}
            </option>
          )}
          {date && !loading && slots.length > 0 && (
            <>
              <option value="">Select a time</option>
              {slots.map((slot) => (
                <option key={slot} value={slot}>
                  {formatSlotLabel(slot)}
                </option>
              ))}
            </>
          )}
        </select>
        {error && !loading && (
          <p role="alert" className="text-danger mt-1.5 text-[13px]">
            {error}{' '}
            <button
              type="button"
              onClick={() => void refresh()}
              className="font-semibold underline underline-offset-2"
            >
              Try again
            </button>
          </p>
        )}
        {date && !loading && !error && slots.length === 0 && (
          <p
            className={`mt-1.5 text-[12px] ${closedReason ? 'text-danger font-semibold' : 'text-gray-500'}`}
          >
            {closedReason
              ? `Closed: ${closedReason}. Please pick another day.`
              : 'This branch is closed or fully booked on that date. Try another day.'}
          </p>
        )}
      </div>
    </div>
  );
}
