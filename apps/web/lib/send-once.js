import { outcomeUnknown } from '@/lib/request-outcome';

/**
 * Requests that must not happen twice, such as a booking.
 *
 * An answer can be lost although the request worked: the API sleeps when idle
 * and can take longer to wake than the client waits. Telling the customer "it
 * failed" then is false, and sending it again books twice or is refused because
 * of their own booking. So the server is asked what happened.
 */

/**
 * Runs [send], or finds out that an earlier try already did it.
 *
 * @template T
 * @param {object} options
 * @param {{ current: null | (() => Promise<T | null | undefined>) }} options.unsure
 *   A ref kept between tries: how to look up the try whose answer was lost.
 * @param {() => Promise<T>} options.send
 * @param {() => Promise<T | null | undefined>} options.find What the server has
 *   if this request worked. Throws when it cannot tell.
 * @param {string} options.lost Shown when nobody can say whether it worked.
 * @returns {Promise<T>}
 */
export async function sendOnce({ unsure, send, find, lost }) {
  const earlier = unsure.current;
  if (earlier) {
    const done = await look(earlier, lost);
    if (done) {
      unsure.current = null;
      return done;
    }
  }
  try {
    const result = await send();
    unsure.current = null;
    return result;
  } catch (err) {
    // A plain refusal is an answer, except when it may be refusing because of
    // the earlier try ("That slot is already booked").
    if (!outcomeUnknown(err) && !earlier) throw err;
    if (outcomeUnknown(err)) unsure.current = find;
    const done = await look(find, lost);
    if (!done) throw err;
    unsure.current = null;
    return done;
  }
}

async function look(find, lost) {
  try {
    return await find();
  } catch (cause) {
    throw new Error(lost, { cause });
  }
}
