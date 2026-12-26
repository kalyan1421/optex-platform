import { publicApi } from '@/lib/api-server';

/**
 * The active delivery zones (Admin → Delivery zones) for the pages that explain
 * delivery. Checkout charges by zone as soon as one is active, so a page that
 * knows only the flat fee would promise the wrong price. Empty means one flat fee.
 */
export async function loadDeliveryZones() {
  try {
    const { zones } = await publicApi({
      revalidate: 300,
      tags: ['delivery-settings'],
    }).delivery.options();
    return zones ?? [];
  } catch (err) {
    console.error('[delivery] could not read the delivery zones:', err);
    return [];
  }
}

/** The lowest charge a customer can meet, for "from KES …". */
export function lowestFee(flatFeeKes, zones) {
  return Math.min(Number(flatFeeKes), ...zones.map((z) => Number(z.feeKes)));
}
