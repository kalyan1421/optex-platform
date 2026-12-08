/**
 * SPEC-12 F: pure delivery-zone helpers. No database, no Nest container — the
 * unit suite drives them directly. The fee itself is computed in SQL
 * (`delivery_quote()`, migration 0107) so `place_order` and the API can never
 * disagree; these helpers only shape what the storefront and the app show.
 */

/** A `delivery_zones` row (migration 0106). */
export interface DeliveryZoneRow {
  id: string;
  name: string;
  counties: string[];
  fee_kes: number;
  free_from_kes: number | null;
  same_day_available: boolean;
  same_day_fee_kes: number | null;
  /** Postgres `time`, e.g. `14:00:00`. */
  same_day_cutoff: string | null;
  active: boolean;
  created_at?: string;
  updated_at?: string;
}

/** A `pickup_stations` row (migration 0106). */
export interface PickupStationRow {
  id: string;
  zone_id: string;
  name: string;
  address: string;
  provider: string;
  lat: number | null;
  lng: number | null;
  active: boolean;
  created_at?: string;
  updated_at?: string;
}

/**
 * The matching key for a county name. Mirrors SQL `delivery_county_key()`:
 * lower case, single spaces, trimmed, no trailing " county". `null` when empty.
 */
export function countyKey(county: string | null | undefined): string | null {
  const key = (county ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/ county$/, '');
  return key.length ? key : null;
}

/** `HH:MM` from a Postgres `time` (`14:00:00` → `14:00`), or null. */
export function cutoffHhMm(cutoff: string | null | undefined): string | null {
  if (!cutoff) return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(cutoff);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}

/** Minutes past midnight in Nairobi (UTC+3, no daylight saving) at `now`. */
export function nairobiMinutes(now: Date): number {
  const utc = now.getUTCHours() * 60 + now.getUTCMinutes();
  return (utc + 180) % 1440;
}

/**
 * Whether same-day delivery can still be chosen in a zone at `now`. Mirrors
 * the SQL check: the zone allows it and Nairobi time is strictly before the
 * cutoff (no cutoff = any time).
 */
export function isSameDayOpen(
  zone: Pick<DeliveryZoneRow, 'same_day_available' | 'same_day_cutoff'>,
  now: Date,
): boolean {
  if (!zone.same_day_available) return false;
  const hhmm = cutoffHhMm(zone.same_day_cutoff);
  if (!hhmm) return true;
  const [h, m] = hhmm.split(':').map(Number);
  return nairobiMinutes(now) < h * 60 + m;
}

/**
 * Cleans an admin-entered county list: trimmed, single-spaced, blanks and
 * duplicates (by {@link countyKey}) dropped, first spelling kept.
 */
export function cleanCounties(counties: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of counties) {
    const name = raw.trim().replace(/\s+/g, ' ');
    const key = countyKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/**
 * Counties of `candidate` already listed by another ACTIVE zone. A county in
 * two active zones would be priced by whichever sorts first, which is never
 * what the owner meant, so the API refuses the save (409).
 */
export function overlappingCounties(
  candidate: { id?: string; counties: string[]; active: boolean },
  zones: Pick<DeliveryZoneRow, 'id' | 'name' | 'counties' | 'active'>[],
): { county: string; zone: string }[] {
  if (!candidate.active) return [];
  const clashes: { county: string; zone: string }[] = [];
  for (const county of candidate.counties) {
    const key = countyKey(county);
    if (!key) continue;
    const other = zones.find(
      (z) => z.active && z.id !== candidate.id && z.counties.some((c) => countyKey(c) === key),
    );
    if (other) clashes.push({ county, zone: other.name });
  }
  return clashes;
}

/** Public view of an active zone (`GET /delivery/options`). */
export interface DeliveryZoneOptionView {
  id: string;
  name: string;
  counties: string[];
  feeKes: number;
  freeFromKes: number | null;
  sameDayAvailable: boolean;
  sameDayFeeKes: number | null;
  /** `HH:MM` Nairobi time, or null for no cutoff. */
  sameDayCutoff: string | null;
  /** True when same-day can be chosen right now. */
  sameDayOpenNow: boolean;
}

/** Public view of an active pickup station. */
export interface PickupStationOptionView {
  id: string;
  zoneId: string;
  zoneName: string;
  name: string;
  address: string;
  provider: string;
  lat: number | null;
  lng: number | null;
}

/** `GET /delivery/options`. */
export interface DeliveryOptionsView {
  flatFeeKes: number;
  freeOverKes: number | null;
  pickupInStore: boolean;
  zones: DeliveryZoneOptionView[];
  stations: PickupStationOptionView[];
}

/** Active zones sorted like SQL picks them (name, then id). */
export function sortZones<T extends Pick<DeliveryZoneRow, 'id' | 'name'>>(zones: T[]): T[] {
  return [...zones].sort((a, b) =>
    a.name === b.name ? (a.id < b.id ? -1 : 1) : a.name < b.name ? -1 : 1,
  );
}

/** Builds the public options view from rows (inactive rows are dropped). */
export function toOptionsView(
  settings: { flat_fee_kes: number; free_over_kes: number | null; pickup_in_store: boolean },
  zones: DeliveryZoneRow[],
  stations: PickupStationRow[],
  now: Date,
): DeliveryOptionsView {
  const active = sortZones(zones.filter((z) => z.active));
  const byId = new Map(active.map((z) => [z.id, z]));
  return {
    flatFeeKes: Number(settings.flat_fee_kes),
    freeOverKes: settings.free_over_kes === null ? null : Number(settings.free_over_kes),
    pickupInStore: settings.pickup_in_store,
    zones: active.map((z) => ({
      id: z.id,
      name: z.name,
      counties: z.counties,
      feeKes: Number(z.fee_kes),
      freeFromKes: z.free_from_kes === null ? null : Number(z.free_from_kes),
      sameDayAvailable: z.same_day_available,
      sameDayFeeKes: z.same_day_fee_kes === null ? null : Number(z.same_day_fee_kes),
      sameDayCutoff: cutoffHhMm(z.same_day_cutoff),
      sameDayOpenNow: isSameDayOpen(z, now),
    })),
    stations: stations
      .filter((s) => s.active && byId.has(s.zone_id))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      .map((s) => ({
        id: s.id,
        zoneId: s.zone_id,
        zoneName: byId.get(s.zone_id)!.name,
        name: s.name,
        address: s.address,
        provider: s.provider,
        lat: s.lat === null ? null : Number(s.lat),
        lng: s.lng === null ? null : Number(s.lng),
      })),
  };
}
