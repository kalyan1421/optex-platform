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

/** One sentence for any failed customer-side call. */
export function customerErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  return customerErrorCopy(err?.code) || err?.message || fallback;
}
