import { publicApi } from '@/lib/api-server';
import { DELIVERY_FEE_KES } from '@/lib/pricing';

/**
 * Delivery settings for Server Components (FAQ, delivery policy). The fee and
 * free-delivery threshold are admin-configurable (Admin → Settings → Lenses &
 * delivery, migration 0058), so pages read them from the public API rather than
 * a constant. The fallback is the owner-confirmed default (2026-12-07) and is
 * only used when the API is unreachable, e.g. at build time.
 */
export const SERVER_FALLBACK_DELIVERY_SETTINGS = {
  flatFeeKes: DELIVERY_FEE_KES,
  freeOverKes: 5000,
  nairobiSameDay: false,
  pickupInStore: true,
};

export async function loadDeliverySettings() {
  try {
    return await publicApi({
      revalidate: 300,
      tags: ['delivery-settings'],
    }).lenses.deliverySettings();
  } catch {
    return SERVER_FALLBACK_DELIVERY_SETTINGS;
  }
}
