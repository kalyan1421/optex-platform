/**
 * Catalogue names read "Full Rim Cat Eye Classic Eyeglasses — Blue/Clear
 * Gradient". Cut to one or two lines on a phone card, every frame looked the
 * same ("Full Rim …"), so cards show the part before the dash as the title and
 * the colour on its own line (phone audit R3).
 */
export function splitProductName(product) {
  const name = String(product?.name ?? '');
  const dash = name.indexOf(' — ');
  if (dash > 0) return { title: name.slice(0, dash), variant: name.slice(dash + 3) };
  return { title: name, variant: product?.colour || '' };
}
