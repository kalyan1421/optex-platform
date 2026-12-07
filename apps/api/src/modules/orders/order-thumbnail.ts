/**
 * Order-list thumbnail: the first line's first product image, as the RAW
 * stored path (`/products/<slug>/front.webp`, `/seed/…`, or a full URL).
 * Clients resolve it exactly as they resolve `product.images` everywhere else
 * (web `resolveImageUrl`, admin storefront prefix, mobile `OPTEX_WEB_URL`).
 *
 * PostgREST types an embedded to-one relation as an array but returns an
 * object at runtime, so both shapes are accepted. `order_items` has no
 * created-at column; the first row PostgREST returns is the "first line".
 */
import { snapshotToView, type LensSelectionView } from '../lenses/lens-pricing';

type EmbeddedProduct = { name?: string | null; images?: string[] | null } | null;

/** A line of the customer order list (`OrderSummaryView.lines`). */
export interface OrderSummaryLineView {
  name: string;
  quantity: number;
  /** Lens snapshot frozen at checkout; null for a frame as sold. */
  lens: LensSelectionView | null;
  /** Per-unit lens price paid. */
  lensPriceKes: number;
}

export interface SummaryLineRow {
  quantity: number;
  lens_selection?: unknown;
  lens_price_kes?: number | string | null;
  product?: EmbeddedProduct | EmbeddedProduct[];
}

function embedded(raw: EmbeddedProduct | EmbeddedProduct[] | undefined): EmbeddedProduct {
  return Array.isArray(raw) ? (raw[0] ?? null) : (raw ?? null);
}

/** Order-list lines: name, quantity and the priced lens choice per line. */
export function summaryLines(items: SummaryLineRow[] | null | undefined): OrderSummaryLineView[] {
  return (items ?? []).map((it) => ({
    name: embedded(it.product)?.name ?? 'Item',
    quantity: Number(it.quantity ?? 0),
    lens: snapshotToView(it.lens_selection),
    lensPriceKes: Number(it.lens_price_kes ?? 0),
  }));
}

export interface ThumbnailItemRow {
  product?: EmbeddedProduct | EmbeddedProduct[];
}

export function resolveFirstImage(items: ThumbnailItemRow[] | null | undefined): string | null {
  for (const item of items ?? []) {
    const product = embedded(item?.product);
    const first = product?.images?.find((img) => typeof img === 'string' && img.length > 0);
    // Only the FIRST line counts — a later line's photo would misrepresent it.
    return first ?? null;
  }
  return null;
}
