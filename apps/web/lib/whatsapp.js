/**
 * WhatsApp click-to-chat links (SPEC-12 D). `number` is digits only in
 * international form, as `GET /api/support/contact` returns it.
 */

export const DEFAULT_WHATSAPP_MESSAGE = 'Hello Optex Opticians, I have a question.';

/** Prefilled message for a product page. */
export function productWhatsappMessage(productName) {
  const name = String(productName ?? '').trim();
  return name
    ? `Hello Optex Opticians, I have a question about the ${name}.`
    : DEFAULT_WHATSAPP_MESSAGE;
}

/** `https://wa.me/<number>?text=<message>`, or null for a missing/invalid number. */
export function whatsappLink(number, message = DEFAULT_WHATSAPP_MESSAGE) {
  if (typeof number !== 'string' || !/^[1-9]\d{8,14}$/.test(number)) return null;
  const text = String(message ?? '').trim();
  return `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}
