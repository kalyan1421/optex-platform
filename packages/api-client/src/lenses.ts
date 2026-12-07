/**
 * Lens configurator + delivery settings (migration 0058/0059): types and the
 * method groups `api.lenses`, `api.admin.lensOptions`, `api.admin.delivery`.
 * Kept in its own file so the hot `client.ts` / `types.ts` only gain a few
 * wiring lines.
 */

/** `lens_options.kind` */
export type LensOptionKind = 'vision' | 'coating';

/** One lens configurator choice (`LensOptionView`). Prices in whole KES. */
export interface LensOption {
  id: string;
  code: string;
  kind: LensOptionKind;
  name: string;
  description: string | null;
  priceKes: number;
  requiresPrescription: boolean;
  sort: number;
  active: boolean;
}

/** Delivery settings (`DeliverySettingsView`). */
export interface DeliverySettings {
  flatFeeKes: number;
  /** Subtotal (frames + lenses, before discount) at which delivery is free; null = never. */
  freeOverKes: number | null;
  nairobiSameDay: boolean;
  pickupInStore: boolean;
}

/**
 * A customer's lens choice for one cart line — ids only; the server prices
 * it. `prescriptionId` or `prescriptionLater: true` is required when the
 * vision type `requiresPrescription`.
 */
export interface LensSelectionInput {
  visionId: string;
  coatingIds?: string[];
  prescriptionId?: string | null;
  prescriptionLater?: boolean;
}

/** One priced option inside a {@link LensSelection}. */
export interface PricedLensOption {
  id: string;
  code: string;
  name: string;
  priceKes: number;
}

/** A priced lens choice on a cart line (current prices) or order line (frozen). */
export interface LensSelection {
  vision: PricedLensOption;
  coatings: PricedLensOption[];
  requiresPrescription: boolean;
  prescriptionId: string | null;
  prescriptionLater: boolean;
  /** Per-unit lens price: vision + coatings. */
  lensPriceKes: number;
  /** Cart only: an option was switched off since it was added — choose again. */
  unavailable?: boolean;
}

/** Delivery quote embedded in the cart. `Cart.totalKes` excludes it. */
export interface DeliveryQuote {
  /** Fee if the customer chooses home delivery at the current subtotal. */
  deliveryFeeKes: number;
  flatFeeKes: number;
  freeOverKes: number | null;
  freeDelivery: boolean;
  /** KES left to reach free delivery; 0 once reached; null without a threshold. */
  remainingForFreeKes: number | null;
  pickupInStore: boolean;
  nairobiSameDay: boolean;
}

/** Body for `POST /admin/lens-options`. */
export interface CreateLensOptionInput {
  code: string;
  kind: LensOptionKind;
  name: string;
  description?: string | null;
  priceKes: number;
  requiresPrescription?: boolean;
  sort?: number;
  active?: boolean;
}

/** Body for `PATCH /admin/lens-options/:id` (`code`/`kind` are fixed). */
export type UpdateLensOptionInput = Partial<Omit<CreateLensOptionInput, 'code' | 'kind'>>;

/** Body for `PUT /admin/delivery/settings`. */
export type UpdateDeliverySettingsInput = DeliverySettings;

/** Stable error codes the cart/checkout may answer with. */
export const LENS_ERROR_CODES = {
  OPTION_UNAVAILABLE: 'LENS_OPTION_UNAVAILABLE',
  COATINGS_NEED_LENS: 'LENS_COATINGS_NEED_LENS',
  PRESCRIPTION_REQUIRED: 'PRESCRIPTION_REQUIRED',
  PRESCRIPTION_NOT_FOUND: 'PRESCRIPTION_NOT_FOUND',
  PICKUP_UNAVAILABLE: 'PICKUP_UNAVAILABLE',
} as const;

/** Public reads (`/lens-options`, `/delivery/settings`). */
export interface LensesApi {
  /** `GET /lens-options` (public) — active options, vision types first. */
  listOptions: () => Promise<LensOption[]>;
  /** `GET /delivery/settings` (public). */
  deliverySettings: () => Promise<DeliverySettings>;
}

/** `api.admin.lensOptions` — permission `settings.write`. */
export interface AdminLensOptionsApi {
  /** `GET /admin/lens-options` — including inactive. */
  list: () => Promise<LensOption[]>;
  /** `POST /admin/lens-options` */
  create: (input: CreateLensOptionInput) => Promise<LensOption>;
  /** `PATCH /admin/lens-options/:id` */
  update: (id: string, input: UpdateLensOptionInput) => Promise<LensOption>;
  /** `DELETE /admin/lens-options/:id` */
  remove: (id: string) => Promise<{ id: string; deleted: true }>;
}

/** `api.admin.delivery` — permission `settings.write`. */
export interface AdminDeliveryApi {
  /** `GET /delivery/settings` */
  get: () => Promise<DeliverySettings>;
  /** `PUT /admin/delivery/settings` */
  update: (input: UpdateDeliverySettingsInput) => Promise<DeliverySettings>;
}

type Requester = <T>(
  path: string,
  options?: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown },
) => Promise<T>;

export function createLensesApi(request: Requester): LensesApi {
  return {
    listOptions: () => request<LensOption[]>('/lens-options'),
    deliverySettings: () => request<DeliverySettings>('/delivery/settings'),
  };
}

export function createAdminLensOptionsApi(request: Requester): AdminLensOptionsApi {
  return {
    list: () => request<LensOption[]>('/admin/lens-options'),
    create: (input) => request<LensOption>('/admin/lens-options', { method: 'POST', body: input }),
    update: (id, input) =>
      request<LensOption>(`/admin/lens-options/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: input,
      }),
    remove: (id) =>
      request<{ id: string; deleted: true }>(`/admin/lens-options/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
  };
}

export function createAdminDeliveryApi(request: Requester): AdminDeliveryApi {
  return {
    get: () => request<DeliverySettings>('/delivery/settings'),
    update: (input) =>
      request<DeliverySettings>('/admin/delivery/settings', { method: 'PUT', body: input }),
  };
}
