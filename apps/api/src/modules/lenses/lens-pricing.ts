import { BadRequestException } from '@nestjs/common';

/**
 * Pure lens + delivery pricing. No database, no Nest container — the unit
 * suite drives it directly. The SQL twins are `lens_selection_snapshot()` and
 * `delivery_fee_kes()` (migration 0059), which `place_order` uses to compute
 * the figures that are actually charged; this module computes the same
 * figures for the cart view and validates a selection before it is stored.
 * Keep the two in step.
 */

/** A `lens_options` row (migration 0058). */
export interface LensOptionRow {
  id: string;
  code: string;
  kind: 'vision' | 'coating';
  name: string;
  description: string | null;
  price_kes: number;
  requires_prescription: boolean;
  sort: number;
  active: boolean;
}

/** The single `delivery_settings` row (migration 0058). */
export interface DeliverySettingsRow {
  flat_fee_kes: number;
  free_over_kes: number | null;
  nairobi_same_day: boolean;
  pickup_in_store: boolean;
}

/**
 * What the API stores in `cart_items.lens_option.lens` — ids only, never
 * prices. Written by {@link normaliseLensSelection}.
 */
export interface StoredLensSelection {
  visionId: string;
  coatingIds: string[];
  prescriptionId: string | null;
  prescriptionLater: boolean;
}

/** Client-supplied selection (validated shape from `LensSelectionDto`). */
export interface LensSelectionInput {
  visionId: string;
  coatingIds?: string[];
  prescriptionId?: string | null;
  prescriptionLater?: boolean;
}

/** One priced option inside a {@link LensSelectionView}. */
export interface PricedLensOptionView {
  id: string;
  code: string;
  name: string;
  priceKes: number;
}

/** The priced lens choice on a cart or order line. */
export interface LensSelectionView {
  vision: PricedLensOptionView;
  coatings: PricedLensOptionView[];
  requiresPrescription: boolean;
  prescriptionId: string | null;
  prescriptionLater: boolean;
  /** Per-unit lens price: vision + coatings. */
  lensPriceKes: number;
}

/** Stable error codes (C7) for a lens selection the customer must fix. */
export const LENS_ERROR = {
  OPTION_UNAVAILABLE: 'LENS_OPTION_UNAVAILABLE',
  COATINGS_NEED_LENS: 'LENS_COATINGS_NEED_LENS',
  PRESCRIPTION_REQUIRED: 'PRESCRIPTION_REQUIRED',
  PRESCRIPTION_NOT_FOUND: 'PRESCRIPTION_NOT_FOUND',
} as const;

/** Stable error code when pickup is chosen but switched off. */
export const PICKUP_UNAVAILABLE = 'PICKUP_UNAVAILABLE';

/** The vision code that means "no lenses" — coatings make no sense on it. */
export const FRAME_ONLY_CODE = 'frame_only';

/** Max coatings on one pair — there are four today; this only bounds input. */
export const MAX_COATINGS = 10;

function priced(o: LensOptionRow): PricedLensOptionView {
  return { id: o.id, code: o.code, name: o.name, priceKes: Number(o.price_kes) };
}

function lensError(code: string, message: string): BadRequestException {
  return new BadRequestException({ code, message });
}

/**
 * Validate a client selection against the live options and return the
 * canonical stored form plus its priced view. Throws a 400 with a stable
 * `code` for anything the customer has to change.
 *
 * `ownsPrescription` answers whether the prescription id belongs to the
 * caller; it is only consulted when the vision type requires a prescription.
 */
export function priceLensSelection(
  input: LensSelectionInput,
  options: LensOptionRow[],
  ownsPrescription: (id: string) => boolean = () => true,
): { stored: StoredLensSelection; view: LensSelectionView } {
  const byId = new Map(options.map((o) => [o.id, o]));
  const vision = byId.get(input.visionId);
  if (!vision || vision.kind !== 'vision' || !vision.active) {
    throw lensError(
      LENS_ERROR.OPTION_UNAVAILABLE,
      'That lens type is no longer available. Please choose again.',
    );
  }

  const coatingIds = [...new Set(input.coatingIds ?? [])];
  const coatings = coatingIds.map((id) => {
    const c = byId.get(id);
    if (!c || c.kind !== 'coating' || !c.active) {
      throw lensError(
        LENS_ERROR.OPTION_UNAVAILABLE,
        'A lens coating you picked is no longer available. Please choose again.',
      );
    }
    return c;
  });
  if (coatings.length > 0 && vision.code === FRAME_ONLY_CODE) {
    throw lensError(
      LENS_ERROR.COATINGS_NEED_LENS,
      'Lens coatings need a lens. Choose a lens type or remove the coatings.',
    );
  }
  coatings.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));

  let prescriptionId: string | null = null;
  let prescriptionLater = false;
  if (vision.requires_prescription) {
    if (input.prescriptionId) {
      if (!ownsPrescription(input.prescriptionId)) {
        throw lensError(
          LENS_ERROR.PRESCRIPTION_NOT_FOUND,
          'That prescription could not be found on your account.',
        );
      }
      prescriptionId = input.prescriptionId;
    } else if (input.prescriptionLater) {
      prescriptionLater = true;
    } else {
      throw lensError(
        LENS_ERROR.PRESCRIPTION_REQUIRED,
        `${vision.name} lenses need a prescription. Upload one, pick a saved one, or choose to send it later.`,
      );
    }
  }

  const lensPriceKes =
    Number(vision.price_kes) + coatings.reduce((s, c) => s + Number(c.price_kes), 0);

  return {
    stored: {
      visionId: vision.id,
      coatingIds: coatings.map((c) => c.id),
      prescriptionId,
      prescriptionLater,
    },
    view: {
      vision: priced(vision),
      coatings: coatings.map(priced),
      requiresPrescription: vision.requires_prescription,
      prescriptionId,
      prescriptionLater,
      lensPriceKes,
    },
  };
}

/**
 * Price a selection already stored on a cart line, for display. Never throws:
 * an option deactivated since it was added comes back `unavailable: true` and
 * contributes 0 — `place_order` refuses the checkout with a readable message,
 * so the customer is told at the point it matters.
 */
export function describeStoredSelection(
  stored: unknown,
  options: LensOptionRow[],
): (LensSelectionView & { unavailable: boolean }) | null {
  if (!stored || typeof stored !== 'object') return null;
  const s = stored as Partial<StoredLensSelection>;
  if (typeof s.visionId !== 'string') return null;
  try {
    const { view } = priceLensSelection(
      {
        visionId: s.visionId,
        coatingIds: Array.isArray(s.coatingIds) ? s.coatingIds.map(String) : [],
        prescriptionId: s.prescriptionId ?? null,
        // A stored selection was valid when written; describe it as stored.
        prescriptionLater: s.prescriptionLater ?? !s.prescriptionId,
      },
      options,
    );
    return { ...view, unavailable: false };
  } catch {
    const byId = new Map(options.map((o) => [o.id, o]));
    const vision = byId.get(s.visionId);
    return {
      vision: vision
        ? priced(vision)
        : { id: s.visionId, code: 'unavailable', name: 'Unavailable lens', priceKes: 0 },
      coatings: [],
      requiresPrescription: vision?.requires_prescription ?? false,
      prescriptionId: s.prescriptionId ?? null,
      prescriptionLater: Boolean(s.prescriptionLater),
      lensPriceKes: 0,
      unavailable: true,
    };
  }
}

/** Delivery choice at checkout. */
export type DeliveryOption = 'delivery' | 'pickup';

/** Delivery breakdown returned with the cart. */
export interface DeliveryQuote {
  /** Fee if the customer chooses home delivery at this subtotal. */
  deliveryFeeKes: number;
  flatFeeKes: number;
  freeOverKes: number | null;
  /** True when the subtotal has reached the free-delivery threshold. */
  freeDelivery: boolean;
  /** KES still to add for free delivery; 0 once reached, null when there is no threshold. */
  remainingForFreeKes: number | null;
  pickupInStore: boolean;
  nairobiSameDay: boolean;
}

/**
 * Fee for a delivery option at a subtotal (frames + lenses, before promo
 * discount and VAT). Pickup is free but refused when switched off. Mirrors
 * SQL `delivery_fee_kes()`.
 */
export function computeDeliveryFee(
  settings: DeliverySettingsRow,
  subtotalKes: number,
  option: DeliveryOption,
): number {
  if (option === 'pickup') {
    if (!settings.pickup_in_store) {
      throw new BadRequestException({
        code: PICKUP_UNAVAILABLE,
        message: 'Store pickup is not available right now. Please choose home delivery.',
      });
    }
    return 0;
  }
  if (settings.free_over_kes !== null && subtotalKes >= Number(settings.free_over_kes)) return 0;
  return Number(settings.flat_fee_kes);
}

/** The cart's delivery block. */
export function quoteDelivery(settings: DeliverySettingsRow, subtotalKes: number): DeliveryQuote {
  const free = settings.free_over_kes === null ? null : Number(settings.free_over_kes);
  const deliveryFeeKes = computeDeliveryFee(settings, subtotalKes, 'delivery');
  return {
    deliveryFeeKes,
    flatFeeKes: Number(settings.flat_fee_kes),
    freeOverKes: free,
    freeDelivery: free !== null && subtotalKes >= free,
    remainingForFreeKes:
      free === null ? null : Math.max(0, Math.round((free - subtotalKes) * 100) / 100),
    pickupInStore: settings.pickup_in_store,
    nairobiSameDay: settings.nairobi_same_day,
  };
}

/** Defaults used if the settings row is missing (pre-0058 database). */
export const DEFAULT_DELIVERY_SETTINGS: DeliverySettingsRow = {
  flat_fee_kes: 300,
  free_over_kes: null,
  nairobi_same_day: false,
  pickup_in_store: true,
};

/** Map a snapshot frozen on `order_items.lens_selection` to the API view. */
export function snapshotToView(snapshot: unknown): LensSelectionView | null {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const s = snapshot as {
    vision?: { id: string; code: string; name: string; price_kes: number };
    coatings?: { id: string; code: string; name: string; price_kes: number }[];
    requires_prescription?: boolean;
    prescription_id?: string | null;
    prescription_later?: boolean;
    lens_price_kes?: number;
  };
  if (!s.vision) return null;
  const p = (o: { id: string; code: string; name: string; price_kes: number }) => ({
    id: o.id,
    code: o.code,
    name: o.name,
    priceKes: Number(o.price_kes),
  });
  return {
    vision: p(s.vision),
    coatings: (s.coatings ?? []).map(p),
    requiresPrescription: Boolean(s.requires_prescription),
    prescriptionId: s.prescription_id ?? null,
    prescriptionLater: Boolean(s.prescription_later),
    lensPriceKes: Number(s.lens_price_kes ?? 0),
  };
}
