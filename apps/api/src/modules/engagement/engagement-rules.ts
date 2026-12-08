/**
 * Pure rules for SPEC-12 D (testimonials, newsletter, WhatsApp click-to-chat).
 * Kept free of Nest and Supabase so the unit suite can cover them directly.
 */

/** Lower-cased, trimmed email: the form stored in `newsletter_subscribers`. */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * Normalises a WhatsApp number to the digits-only international form that
 * `https://wa.me/<number>` expects, or returns null when it cannot be one.
 *
 * Accepts what staff are likely to type: spaces, dashes, brackets, a leading
 * `+` or `00`, and a Kenyan local number (`07…`/`01…`, 10 digits), which is
 * rewritten to `254…`. The result must be 9–15 digits (E.164's limit) and must
 * not start with 0.
 */
export function normalizeWhatsappNumber(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^[+\d\s().-]+$/.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('00')) digits = digits.slice(2);
  else if (!trimmed.startsWith('+') && /^0[17]\d{8}$/.test(digits))
    digits = `254${digits.slice(1)}`;
  if (!/^[1-9]\d{8,14}$/.test(digits)) return null;
  return digits;
}

/**
 * A stored setting value back to a number, or null. The column is jsonb, so a
 * hand-edited row could hold anything; only a valid digits string counts.
 */
export function whatsappNumberFromSetting(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return /^[1-9]\d{8,14}$/.test(value) ? value : null;
}

/**
 * A testimonial photo: an https URL, or a site-relative path such as
 * `/testimonials/jane.webp` served by the storefront. Nothing else (no
 * `javascript:`, `data:` or plain http), because the value lands in an
 * `<img src>` on the home page.
 */
export function isAllowedPhotoUrl(value: string): boolean {
  const v = value.trim();
  if (!v || v.length > 500) return false;
  if (v.startsWith('/')) return !v.startsWith('//') && !/[\s\\]/.test(v);
  try {
    const url = new URL(v);
    return url.protocol === 'https:' && !!url.hostname;
  } catch {
    return false;
  }
}

/** Collapses internal whitespace and trims; '' becomes null for optional text. */
export function cleanOptionalText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const v = value.replace(/\s+/g, ' ').trim();
  return v ? v : null;
}

/** Unsubscribe tokens are 64 lowercase hex chars (0103's default). */
export function isWellFormedUnsubscribeToken(token: unknown): token is string {
  return typeof token === 'string' && /^[0-9a-f]{64}$/.test(token);
}
