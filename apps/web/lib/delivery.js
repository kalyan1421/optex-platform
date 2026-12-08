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

// ─── SPEC-12 F: delivery zones, pickup stations, same-day ───────────────────
// `GET /delivery/options` (migrations 0106–0107). The server's
// `delivery_quote()` is the authority; this mirrors it so checkout can show
// the figure before the customer commits. With no active zone (`zones: []`,
// the default) every result below equals `deliveryFeeKes()` above exactly.

/** What the storefront assumes until the options load (or if they fail). */
export const EMPTY_DELIVERY_OPTIONS = { zones: [], stations: [] };

let cachedOptions = null;
let inflightOptions = null;

function loadDeliveryOptions() {
  if (cachedOptions) return Promise.resolve(cachedOptions);
  if (!inflightOptions) {
    inflightOptions = api.delivery
      .options()
      .then((o) => {
        cachedOptions = o;
        return o;
      })
      .catch(() => EMPTY_DELIVERY_OPTIONS)
      .finally(() => {
        inflightOptions = null;
      });
  }
  return inflightOptions;
}

/** Active zones and stations for client components; empty until loaded. */
export function useDeliveryOptions() {
  const [options, setOptions] = useState(cachedOptions ?? EMPTY_DELIVERY_OPTIONS);
  useEffect(() => {
    let alive = true;
    loadDeliveryOptions().then((o) => {
      if (alive) setOptions(o);
    });
    return () => {
      alive = false;
    };
  }, []);
  return options;
}

/** County matching key; mirrors SQL `delivery_county_key()`. */
export function countyKey(county) {
  const key = String(county ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/ county$/, '');
  return key.length ? key : null;
}

/** The active zone whose counties list `county` (first by name), or null. */
export function zoneForCounty(options, county) {
  const key = countyKey(county);
  if (!key) return null;
  return (options?.zones ?? []).find((z) => z.counties.some((c) => countyKey(c) === key)) ?? null;
}

function zoneBaseFee(zone, subtotalKes) {
  if (
    zone.freeFromKes !== null &&
    zone.freeFromKes !== undefined &&
    subtotalKes >= zone.freeFromKes
  )
    return 0;
  return Number(zone.feeKes);
}

/**
 * The fee for a checkout choice, mirroring SQL `delivery_quote()`:
 * `{ feeKes, zone, station, sameDayOffered, sameDay }`. `sameDayOffered` says
 * whether the same-day toggle should show for this address right now.
 */
export function quoteDelivery(settings, options, subtotalKes, choice = {}) {
  const option = choice.option ?? 'delivery';
  if (option === 'pickup') {
    return { feeKes: 0, zone: null, station: null, sameDayOffered: false, sameDay: false };
  }
  if (option === 'station') {
    const station = (options?.stations ?? []).find((s) => s.id === choice.stationId) ?? null;
    const zone = station
      ? ((options?.zones ?? []).find((z) => z.id === station.zoneId) ?? null)
      : null;
    return {
      feeKes: zone ? zoneBaseFee(zone, subtotalKes) : 0,
      zone,
      station,
      sameDayOffered: false,
      sameDay: false,
    };
  }
  const zone = zoneForCounty(options, choice.county);
  if (!zone) {
    return {
      feeKes: deliveryFeeKes(settings, subtotalKes, 'delivery'),
      zone: null,
      station: null,
      sameDayOffered: false,
      sameDay: false,
    };
  }
  const sameDayOffered = Boolean(zone.sameDayAvailable && zone.sameDayOpenNow);
  const sameDay = sameDayOffered && Boolean(choice.sameDay);
  return {
    feeKes: zoneBaseFee(zone, subtotalKes) + (sameDay ? Number(zone.sameDayFeeKes ?? 0) : 0),
    zone,
    station: null,
    sameDayOffered,
    sameDay,
  };
}

/** One line describing an order's delivery choice, or null (order detail, receipt). */
export function describeOrderDelivery(delivery) {
  if (!delivery) return null;
  const s = delivery.pickupStation;
  if (s) return `Pickup station: ${s.name}, ${s.address} (${s.provider})`;
  if (delivery.sameDay) return 'Same-day delivery';
  return null;
}
