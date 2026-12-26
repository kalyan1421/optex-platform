/**
 * Customer-facing copy for the stable API error `code`s a shopper can hit
 * (contract C7). Branch on `code`, never on message text. Payment/checkout
 * codes with order-specific wording stay in `lib/payments.js`.
 */
const CUSTOMER_ERROR_COPY = {
  PROMO_CODES_DISABLED: 'Promo codes are not available right now.',
  LENS_OPTION_UNAVAILABLE:
    'A lens option you picked is no longer offered. Use "Change lenses" to choose again.',
  LENS_COATINGS_NEED_LENS: 'Lens coatings need a lens. Choose a lens type or remove the coatings.',
  PRESCRIPTION_REQUIRED:
    'These lenses need a prescription. Pick a saved one, upload one, or choose to send it later.',
  PRESCRIPTION_NOT_FOUND:
    'We could not find that prescription on your account. Please choose another or upload it again.',
  PICKUP_UNAVAILABLE: 'Branch pickup is not available right now. Please choose home delivery.',
  COD_DISABLED: 'Cash on delivery is not available right now. Please pay with M-Pesa or card.',
  STAFF_ACCOUNT:
    'This is a staff account. Please use a personal customer account to shop or manage your profile.',
  AUTH_RATE_LIMITED: 'Too many attempts. Please wait a minute and try again.',
  APPOINTMENT_CANCELLED: 'This appointment has already been cancelled.',
  ALREADY_PAID: 'This order has already been paid.',
};

/** Copy for a known customer-facing `code`, or null to use the server's message. */
export function customerErrorCopy(code) {
  return (code && CUSTOMER_ERROR_COPY[code]) || null;
}

const OFFLINE = 'You appear to be offline. Check your connection and try again.';
const UNREACHABLE = 'We could not reach Optex. Check your connection and try again.';
const BAD_LINK = 'We could not find that. The link may be incomplete or out of date.';
const TOO_MANY = 'Too many attempts in a short time. Please wait a minute and try again.';

/**
 * The API's own words, when they were written for a person: a refusal (4xx)
 * or a 503, which the API only answers in its own sentences ("If the M-Pesa
 * prompt appears on your phone…"). Everything else is a fault talking: a
 * crash's "Internal server error", a proxy's HTML page, the browser's "Failed
 * to fetch" / "Load failed".
 */
function writtenForCustomers(err) {
  const { status, message, body } = err ?? {};
  if (typeof status !== 'number' || !message) return null;
  if (message.startsWith('Validation failed (')) return BAD_LINK;
  // Our API always answers with a JSON body; without one, a proxy answered.
  if (err.name === 'ApiError' && !body) return null;
  if (status >= 400 && status < 500) return message;
  return status === 503 ? message : null;
}

/**
 * One sentence for any failed customer-side call. Always use this instead of
 * `err.message`: the pages that printed the message showed customers
 * "Internal server error" whenever the API was down.
 *
 * @param {unknown} err What the call threw.
 * @param {string} [fallback] What did not happen, and what to do now.
 */
export function customerErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  const coded = customerErrorCopy(err?.code);
  if (coded) return coded;
  // The limiter's own text is "ThrottlerException: Too Many Requests".
  if (err?.status === 429 && !/^\S+ .*\.$/.test(err.message ?? '')) return TOO_MANY;
  const written = writtenForCustomers(err);
  if (written) return written;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return OFFLINE;
  // No answer at all: fetch throws a TypeError, Supabase Auth reports status 0.
  if (err?.name === 'TypeError' || err?.status === 0) return UNREACHABLE;
  // A sentence thrown by our own code, such as the API client's time-out.
  if (err?.name === 'Error' && err.message && err.status === undefined) return err.message;
  return fallback;
}
