import { formatKesNumber } from '@optex/ui/lib/format';

/**
 * One currency label across the storefront: "KES 1,234".
 *
 * `formatKes` from @optex/ui goes through `Intl` with the en-KE locale, which
 * prints "Ksh", while the page layouts hardcoded "KSH." — three spellings of
 * the same currency on one checkout. Built on `formatKesNumber` (a fixed-locale
 * `Intl.NumberFormat`), so server and client render identical text and there
 * is no hydration mismatch, unlike a bare `toLocaleString()` that follows the
 * visitor's browser locale.
 *
 * @param {number|string|null|undefined} amount
 * @param {{ precise?: boolean }} [opts] precise = always two decimals (money totals).
 */
export function kes(amount, { precise = false } = {}) {
  const n = formatKesNumber(amount == null ? amount : Number(amount), { precise });
  return n === '—' ? n : `KES ${n}`;
}

export const CURRENCY_LABEL = 'KES';
