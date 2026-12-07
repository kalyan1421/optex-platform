/**
 * Log redaction for personal data (launch-readiness security item).
 *
 * Phone numbers identify a customer as surely as a name, and log lines are
 * shipped to third-party log storage with a wider audience than the database.
 * Keep enough to correlate (country code + last 3 digits), drop the rest.
 */

/** `254712345678` → `2547******678`; anything shorter than 7 digits → `***`. */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return '(none)';
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length < 7) return '***';
  return `${digits.slice(0, 4)}${'*'.repeat(digits.length - 7)}${digits.slice(-3)}`;
}

/**
 * Masks Kenyan MSISDNs (`2547…`, `+2541…`, `07…`, `01…`) in free text, e.g. a
 * provider error body echoed into a log line. Deliberately narrow — order
 * numbers (`OPX-2026-000123`) and amounts must survive.
 */
export function redactPhones(text: string): string {
  return text.replace(/(?<![\w-])(?:\+?254|0)[17]\d{8}(?!\d)/g, (m) => maskPhone(m));
}
