/**
 * Kenyan mobile numbers, as M-Pesa needs them.
 *
 * `@optex/validators`' `phoneKE` accepts `07…`/`01…`/`+254…` but not the bare
 * `2547…` form Safaricom itself prints, and it validates without normalising —
 * so a local helper rather than a second, slightly different regex inline in
 * every form. Accepts spaces, dashes and a leading `+`.
 *
 *   0712 345 678   → 254712345678
 *   0110 345 678   → 254110345678
 *   +254 712 345678 → 254712345678
 *   254112345678   → 254112345678
 *   712345678      → 254712345678
 */
const KE_MOBILE = /^(?:\+?254|0)?([17]\d{8})$/;

/**
 * @param {string | null | undefined} input
 * @returns {string | null} `2547XXXXXXXX` / `2541XXXXXXXX`, or null if not a Kenyan mobile.
 */
export function normalizeKenyanPhone(input) {
  if (!input) return null;
  const compact = String(input).replace(/[\s\-().]/g, '');
  const match = KE_MOBILE.exec(compact);
  return match ? `254${match[1]}` : null;
}

/** True when `input` is a Kenyan mobile number in any accepted form. */
export function isKenyanPhone(input) {
  return normalizeKenyanPhone(input) !== null;
}

export const KENYAN_PHONE_HINT = 'Enter a Kenyan mobile number, e.g. 0712 345 678 or 0110 345 678.';
