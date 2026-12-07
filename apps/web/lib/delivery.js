'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { DELIVERY_FEE_KES } from '@/lib/pricing';

/**
 * Admin-configurable delivery settings (Admin → Settings → Lenses & delivery,
 * migration 0058). The server is the authority — `place_order` recomputes the
 * fee with the same rule — this only lets the cart and checkout show the
 * figure the order will charge before the customer commits.
 */

/** What the storefront assumes until the settings load (or if they fail). */
export const FALLBACK_DELIVERY_SETTINGS = {
  flatFeeKes: DELIVERY_FEE_KES,
  freeOverKes: null,
  nairobiSameDay: false,
  pickupInStore: true,
};

let cached = null;
let inflight = null;

function loadDeliverySettings() {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = api.lenses
      .deliverySettings()
      .then((s) => {
        cached = s;
        return s;
      })
      .catch(() => FALLBACK_DELIVERY_SETTINGS)
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** Delivery settings for client components; fallback values until loaded. */
export function useDeliverySettings() {
  const [settings, setSettings] = useState(cached ?? FALLBACK_DELIVERY_SETTINGS);
  useEffect(() => {
    let alive = true;
    loadDeliverySettings().then((s) => {
      if (alive) setSettings(s);
    });
    return () => {
      alive = false;
    };
  }, []);
  return settings;
}

/**
 * Fee for a delivery option at a subtotal (frames + lenses, before discount
 * and VAT). Mirrors the API's `computeDeliveryFee` / SQL `delivery_fee_kes`.
 */
export function deliveryFeeKes(settings, subtotalKes, deliveryOption = 'delivery') {
  if (deliveryOption === 'pickup') return 0;
  const s = settings ?? FALLBACK_DELIVERY_SETTINGS;
  if (s.freeOverKes !== null && s.freeOverKes !== undefined && subtotalKes >= s.freeOverKes) {
    return 0;
  }
  return Number(s.flatFeeKes);
}

/** KES left until free delivery; `null` when there is no threshold. */
export function remainingForFreeDelivery(settings, subtotalKes) {
  const s = settings ?? FALLBACK_DELIVERY_SETTINGS;
  if (s.freeOverKes === null || s.freeOverKes === undefined) return null;
  return Math.max(0, Math.round((s.freeOverKes - subtotalKes) * 100) / 100);
}
