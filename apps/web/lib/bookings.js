'use client';

import { api } from '@/lib/api';
import { sendOnce } from '@/lib/send-once';

/** The instant a branch means by a date and a "HH:MM" time (Kenya has no DST). */
function instant(date, time) {
  return new Date(`${date}T${time}:00+03:00`).getTime();
}

const OPEN_STATUSES = ['pending', 'confirmed', 'rescheduled'];

function isAt(row, date, time) {
  return OPEN_STATUSES.includes(row.status) && Date.parse(row.scheduled_at) === instant(date, time);
}

/**
 * `POST /appointments` without booking twice when the answer is lost. Resolves
 * with the booking, which after a lost answer is the one an earlier try made:
 * show its details, not the form's.
 */
export function bookAppointment(input, unsure) {
  return sendOnce({
    unsure,
    send: () => api.appointments.create(input),
    find: async () =>
      (await api.appointments.listMine()).find(
        (row) => row.branch_id === input.branchId && isAt(row, input.date, input.time),
      ),
    lost: 'The connection dropped, so we do not know yet if your appointment was booked. Please press the button again: we check first, so you are never booked twice.',
  });
}

/** `PATCH /appointments/:id/reschedule`, with the same care. */
export function moveAppointment(id, { date, time }, unsure) {
  const find = async () =>
    (await api.appointments.listMine()).find((row) => row.id === id && isAt(row, date, time));
  // Moving twice does no harm, so only the time wanted now matters: finding it
  // at an earlier try's time must not count as done.
  if (unsure.current) unsure.current = find;
  return sendOnce({
    unsure,
    send: () => api.appointments.reschedule(id, { date, time }),
    find,
    lost: 'The connection dropped, so we do not know yet if your appointment was moved. Please press the button again and we will check first.',
  });
}

/** `PATCH /appointments/:id/cancel`, with the same care. */
export function cancelAppointment(id) {
  return sendOnce({
    unsure: { current: null },
    send: () => api.appointments.cancel(id),
    find: async () =>
      (await api.appointments.listMine()).find(
        (row) => row.id === id && row.status === 'cancelled',
      ),
    lost: 'The connection dropped, so we do not know yet if your appointment was cancelled. Please reload this page to see.',
  });
}
