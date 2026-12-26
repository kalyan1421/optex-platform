'use client';

import { useEffect, useRef, useState } from 'react';
import { moveAppointment } from '@/lib/bookings';
import SlotPicker, { formatSlotLabel, useAvailableSlots } from './SlotPicker';
import { customerErrorMessage } from '@/lib/errors';

/** An ISO timestamp's Nairobi calendar date, `YYYY-MM-DD`. */
function nairobiDate(iso) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(iso));
  const v = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${v.year}-${v.month}-${v.day}`;
}

/**
 * "Reschedule" on an upcoming appointment in the profile (SPEC-12 D).
 *
 * Reuses the booking wizard's slot picker against the appointment's own
 * branch, optometrist and consultation type, then calls the existing
 * `PATCH /appointments/:id/reschedule`, which re-validates the slot on the
 * server. The dialog is a fixed overlay, so opening it never moves the page.
 *
 * @param {{ appointment: import('@optex/api-client').Appointment,
 *           onRescheduled: (updated: import('@optex/api-client').Appointment) => void }} props
 */
export default function RescheduleAppointment({ appointment, onRescheduled }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  // A move whose answer was lost: looked up before the customer is told it failed.
  const unsure = useRef(null);
  const triggerRef = useRef(null);
  const dialogRef = useRef(null);

  const availability = useAvailableSlots({
    branchId: open ? appointment.branch_id : undefined,
    date,
    optometristId: appointment.optometrist_id ?? undefined,
    consultationTypeId: appointment.consultation_type_id ?? undefined,
  });
  const { slots, loading } = availability;

  useEffect(() => {
    if (!loading) setTime((current) => (slots.includes(current) ? current : ''));
  }, [slots, loading]);

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.querySelector('input')?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape' && !submitting) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, submitting]);

  function openDialog() {
    setDate(nairobiDate(appointment.scheduled_at));
    setTime('');
    setError('');
    setOpen(true);
  }

  function close() {
    setOpen(false);
    setError('');
    triggerRef.current?.focus();
  }

  async function submit() {
    if (!date || !time) return;
    setSubmitting(true);
    setError('');
    try {
      const updated = await moveAppointment(appointment.id, { date, time }, unsure);
      onRescheduled(updated);
      setOpen(false);
      triggerRef.current?.focus();
    } catch (err) {
      setError(
        err?.code === 'NO_OPTOMETRIST_AVAILABLE'
          ? `${err.message} Please pick another time.`
          : customerErrorMessage(err, 'Your appointment was not moved. Please try again.'),
      );
      if (!unsure.current) void availability.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  const titleId = `reschedule-title-${appointment.id}`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openDialog}
        className="hover:border-brand-blue hover:text-brand-blue whitespace-nowrap rounded-full border border-gray-200 bg-white px-4 py-2 text-[12px] font-bold uppercase tracking-wider text-gray-600 transition-colors"
      >
        Reschedule
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="w-full max-w-[560px] rounded-[24px] bg-white p-6 shadow-2xl sm:p-8"
          >
            <h2 id={titleId} className="text-brand-blue m-0 mb-2 text-[22px] font-bold">
              Reschedule appointment
            </h2>
            <p className="m-0 mb-5 text-[14px] leading-relaxed text-[#464652]">
              Pick a new date and time at the same branch. Only times that are free are shown.
            </p>

            <SlotPicker
              idPrefix={`reschedule-${appointment.id}`}
              date={date}
              onDateChange={(next) => {
                setDate(next);
                setTime('');
              }}
              time={time}
              onTimeChange={setTime}
              availability={availability}
              dateLabel="New date"
              timeLabel="New time"
            />

            {/* Reserved line so an error does not resize the dialog. */}
            <p role="alert" className="text-danger m-0 mt-4 min-h-[20px] text-[13px] font-medium">
              {error}
            </p>

            <div className="mt-4 flex flex-wrap justify-end gap-3">
              <button
                type="button"
                onClick={close}
                disabled={submitting}
                className="rounded-full border border-[#C7C5D4] px-5 py-2.5 text-[13px] font-bold text-[#464652] transition-colors hover:bg-gray-50 disabled:opacity-60"
              >
                Keep current time
              </button>
              <button
                type="button"
                onClick={() => void submit()}
                disabled={submitting || !date || !time}
                className="hover:bg-brand-blue-deep bg-brand-blue rounded-full px-5 py-2.5 text-[13px] font-bold text-white transition-colors disabled:opacity-60"
              >
                {submitting
                  ? 'Saving…'
                  : time
                    ? `Move to ${formatSlotLabel(time)}`
                    : 'Choose a time'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
