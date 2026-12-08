// SPEC-12 F
/**
 * Delivery zones and pickup stations (migrations 0106–0107): the public
 * checkout options (`api.delivery`) and the admin editor
 * (`api.admin.deliveryZones`, permission `settings.write`).
 */

/** An active zone as checkout sees it (`GET /delivery/options`). */
export interface DeliveryZoneOption {
  id: string;
  name: string;
  counties: string[];
  feeKes: number;
  /** Subtotal from which the base fee is waived; null = never free in this zone. */
  freeFromKes: number | null;
  sameDayAvailable: boolean;
  sameDayFeeKes: number | null;
  /** `HH:MM` Nairobi time; null = no cutoff. */
  sameDayCutoff: string | null;
  /** True when same-day can be chosen right now. */
  sameDayOpenNow: boolean;
}

/** An active pickup station (`GET /delivery/options`). */
export interface PickupStationOption {
  id: string;
  zoneId: string;
  zoneName: string;
  name: string;
  address: string;
  provider: string;
  lat: number | null;
  lng: number | null;
}

/**
 * `GET /delivery/options` (public). `zones` is empty until the owner configures
 * one; checkout then charges the flat fee exactly as before.
 */
export interface DeliveryOptions {
  flatFeeKes: number;
  freeOverKes: number | null;
  pickupInStore: boolean;
  /** Active zones, sorted by name (the order the server matches counties in). */
  zones: DeliveryZoneOption[];
  stations: PickupStationOption[];
}

/** Admin view of a zone. */
export interface DeliveryZone {
  id: string;
  name: string;
  counties: string[];
  feeKes: number;
  freeFromKes: number | null;
  sameDayAvailable: boolean;
  sameDayFeeKes: number | null;
  sameDayCutoff: string | null;
  active: boolean;
  stationCount: number;
}

/** Body for `POST /admin/delivery/zones`. */
export interface CreateDeliveryZoneInput {
  name: string;
  counties: string[];
  feeKes: number;
  freeFromKes?: number | null;
  sameDayAvailable?: boolean;
  sameDayFeeKes?: number | null;
  /** `HH:MM`, Nairobi time. */
  sameDayCutoff?: string | null;
  active?: boolean;
}

export type UpdateDeliveryZoneInput = Partial<CreateDeliveryZoneInput>;

/** Admin view of a pickup station. */
export interface PickupStation {
  id: string;
  zoneId: string;
  zoneName: string | null;
  name: string;
  address: string;
  provider: string;
  lat: number | null;
  lng: number | null;
  active: boolean;
}

/** Body for `POST /admin/delivery/stations`. */
export interface CreatePickupStationInput {
  zoneId: string;
  name: string;
  address: string;
  /** Defaults to `Wells Fargo`. */
  provider?: string;
  lat?: number | null;
  lng?: number | null;
  active?: boolean;
}

export type UpdatePickupStationInput = Partial<CreatePickupStationInput>;

/** How an order is fulfilled (`OrderDetail.delivery`). */
export interface OrderDelivery {
  option: 'delivery' | 'pickup' | 'station';
  zone: { id: string; name: string } | null;
  pickupStation: { id: string; name: string; address: string; provider: string } | null;
  sameDay: boolean;
}

/** Error codes from the delivery admin endpoints. */
export const DELIVERY_ERROR = {
  ZONE_OVERLAP: 'DELIVERY_ZONE_OVERLAP',
  ZONE_IN_USE: 'DELIVERY_ZONE_IN_USE',
  STATION_IN_USE: 'PICKUP_STATION_IN_USE',
  SAME_DAY_UNAVAILABLE: 'SAME_DAY_UNAVAILABLE',
} as const;

/** `api.delivery` (public). */
export interface DeliveryApi {
  /** `GET /delivery/options` */
  options: () => Promise<DeliveryOptions>;
}

/** `api.admin.deliveryZones` — permission `settings.write`. */
export interface AdminDeliveryZonesApi {
  listZones: () => Promise<DeliveryZone[]>;
  createZone: (input: CreateDeliveryZoneInput) => Promise<DeliveryZone>;
  updateZone: (id: string, input: UpdateDeliveryZoneInput) => Promise<DeliveryZone>;
  removeZone: (id: string) => Promise<{ id: string; deleted: true }>;
  listStations: () => Promise<PickupStation[]>;
  createStation: (input: CreatePickupStationInput) => Promise<PickupStation>;
  updateStation: (id: string, input: UpdatePickupStationInput) => Promise<PickupStation>;
  removeStation: (id: string) => Promise<{ id: string; deleted: true }>;
}

type Requester = <T>(
  path: string,
  options?: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown },
) => Promise<T>;

export function createDeliveryApi(request: Requester): DeliveryApi {
  return { options: () => request<DeliveryOptions>('/delivery/options') };
}

export function createAdminDeliveryZonesApi(request: Requester): AdminDeliveryZonesApi {
  const id = (v: string) => encodeURIComponent(v);
  return {
    listZones: () => request<DeliveryZone[]>('/admin/delivery/zones'),
    createZone: (input) =>
      request<DeliveryZone>('/admin/delivery/zones', { method: 'POST', body: input }),
    updateZone: (zoneId, input) =>
      request<DeliveryZone>(`/admin/delivery/zones/${id(zoneId)}`, {
        method: 'PATCH',
        body: input,
      }),
    removeZone: (zoneId) =>
      request<{ id: string; deleted: true }>(`/admin/delivery/zones/${id(zoneId)}`, {
        method: 'DELETE',
      }),
    listStations: () => request<PickupStation[]>('/admin/delivery/stations'),
    createStation: (input) =>
      request<PickupStation>('/admin/delivery/stations', { method: 'POST', body: input }),
    updateStation: (stationId, input) =>
      request<PickupStation>(`/admin/delivery/stations/${id(stationId)}`, {
        method: 'PATCH',
        body: input,
      }),
    removeStation: (stationId) =>
      request<{ id: string; deleted: true }>(`/admin/delivery/stations/${id(stationId)}`, {
        method: 'DELETE',
      }),
  };
}
