import { publicApi } from '@/lib/api-server';

/**
 * The WhatsApp click-to-chat number for Server Components (SPEC-12 D,
 * `GET /api/support/contact`). Digits only, or null when unset, unreadable
 * or the API cannot be reached (e.g. at build time) — every caller treats
 * null as "hide the button", so an outage never shows a broken link.
 */
export async function loadWhatsappNumber() {
  try {
    const contact = await publicApi({
      revalidate: 300,
      tags: ['support-contact'],
    }).engagement.supportContact();
    const n = contact?.whatsappNumber;
    return typeof n === 'string' && /^[1-9]\d{8,14}$/.test(n) ? n : null;
  } catch {
    return null;
  }
}
