import { kes } from '@/lib/money';

/**
 * Human description of a priced lens choice (`LensSelection` from the API, or
 * the guest-cart copy the PDP builds in the same shape). Used by the cart,
 * checkout summary and order pages so every surface says the same thing.
 *
 * @returns {string} e.g. "Single vision + Anti-glare (+KES 3,500) · Prescription: send later"
 */
export function describeLens(lens) {
  if (!lens || !lens.vision) return '';
  const parts = [lens.vision.name, ...(lens.coatings ?? []).map((c) => c.name)];
  const price = Number(lens.lensPriceKes ?? 0);
  let text = `Lenses: ${parts.join(' + ')}`;
  if (price > 0) text += ` (+${kes(price)})`;
  if (lens.requiresPrescription) {
    text += lens.prescriptionId
      ? ' · Prescription: on file'
      : lens.prescriptionLater
        ? " · Prescription: you'll send it later"
        : '';
  }
  if (lens.unavailable) text += ' · No longer available — please choose again';
  return text;
}
