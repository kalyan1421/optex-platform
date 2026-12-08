'use client';

import { useCallback, useEffect, useState } from 'react';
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

/**
 * Live availability for a branch and date. A stale in-flight response never
 * overwrites a newer one. `refresh()` re-reads the current date (after a
 * failed booking, say) and resolves with the new slot list.
 */
export function useAvailableSlots({ branchId, date, optometristId, consultationTypeId }) {
  const [slots, setSlots] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [closedReason, setClosedReason] = useState('');

  const fetchSlots = useCallback(
    () =>
      api.appointments.slots({
        branchId,
        date,
        optometristId: optometristId || undefined,
        consultationTypeId: consultationTypeId || undefined,
      }),
    [branchId, date, optometristId, consultationTypeId],
  );

  useEffect(() => {
    if (!branchId || !date) {
      setSlots([]);
      setError('');
      setClosedReason('');
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    setClosedReason('');
    fetchSlots()
      .then((res) => {
        if (cancelled) return;
        setSlots(res.slots ?? []);
        setClosedReason(res.closedReason ?? '');
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('slots lookup failed:', err);
        setSlots([]);
        setError('Could not load available times. Please try again.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [branchId, date, fetchSlots]);

  const refresh = useCallback(async () => {
    if (!branchId || !date) return [];
    try {
      const res = await fetchSlots();
      const available = res.slots ?? [];
      setSlots(available);
      setClosedReason(res.closedReason ?? '');
      return available;
    } catch {
      return null;
    }
  }, [branchId, date, fetchSlots]);

  return { slots, loading, error, closedReason, refresh };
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
  const { slots, loading, error, closedReason } = availability;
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
            <option value="">No times available on this date</option>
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
        {error && <p className="mt-1.5 text-[12px] text-[#E53935]">{error}</p>}
        {date && !loading && !error && slots.length === 0 && (
          <p
            className={`mt-1.5 text-[12px] ${closedReason ? 'font-semibold text-[#E53935]' : 'text-gray-500'}`}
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
