'use client';

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { resolveImageUrl } from '@/lib/product-image';
import { describeLens } from '@/lib/lenses';
import { customerErrorMessage } from '@/lib/errors';

const CartContext = createContext();

export const useCart = () => useContext(CartContext);

/**
 * Map an API cart line onto the shape the UI renders.
 *
 * Prices come from the server on every response — the client never computes a
 * line total or a cart total, so what the customer sees is always a figure the
 * server actually blessed.
 */
/** Human labels for the configuration keys the PDP currently sends. */
const LENS_OPTION_LABELS = { frameColor: 'Frame' };

/**
 * Renders a line's configuration the way the shopper picked it.
 *
 * The guest cart keeps the label the PDP supplies ("Frame: Black"); the
 * account cart only gets `lensOption` back from the API and used to show it as
 * `JSON.stringify` output — so the same line read "Frame: Black" signed out and
 * `{"frameColor":"black"}` signed in. Formatting here means both carts, and the
 * checkout summary that reads the same field, say the same thing.
 *
 * Unknown keys degrade rather than disappear: `lensCoating` becomes
 * "Lens Coating", so a configurator that adds fields stays readable before
 * anyone adds a label for them.
 */
function formatLensOption(lensOption) {
  if (!lensOption || typeof lensOption !== 'object') return '';
  return Object.entries(lensOption)
    .map(([key, value]) => {
      const label =
        LENS_OPTION_LABELS[key] ??
        key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
      const text = String(value ?? '');
      return `${label}: ${text.charAt(0).toUpperCase()}${text.slice(1)}`;
    })
    .join(', ');
}

function apiItemToCartItem(item) {
  return {
    id: item.id,
    productId: item.productId,
    title: item.product.name,
    // Frame + lenses per unit (the API's `unitPriceKes`); older API builds
    // without lenses only send the frame price.
    price: String(item.unitPriceKes ?? item.product.priceKes),
    // The cart API returns the RAW stored path (product.images[0] server-side),
    // not a displayable URL — seed products are `/seed/<name>.png`, which is
    // meaningless outside the resolution table `resolveImageUrl` applies. Every
    // other listing already goes through it via `getProductImageUrl`; this is
    // the one place with a single path rather than a `product.images` array.
    image: resolveImageUrl(item.product.image),
    quantity: item.quantity,
    brand: item.product.brand ?? '',
    variant: [describeLens(item.lens), formatLensOption(item.lensOption)]
      .filter(Boolean)
      .join(' · '),
    lens: item.lens ?? null,
  };
}

/**
 * Where the guest cart lives between page loads.
 *
 * A signed-out cart has no server row — orders require an account — so without
 * this it existed only in React state and any full page load discarded it.
 * That made it impossible to fill a cart and then sign in to buy, which is the
 * one journey a guest cart exists to support.
 */
const GUEST_CART_KEY = 'optex.guest-cart.v1';

function readGuestCart() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GUEST_CART_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    // Corrupt or unavailable (private mode, quota) — an empty cart is a safe
    // fallback, and never worth breaking the page over.
    return [];
  }
}

function writeGuestCart(items) {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) window.localStorage.removeItem(GUEST_CART_KEY);
    else window.localStorage.setItem(GUEST_CART_KEY, JSON.stringify(items));
  } catch {
    // Storage full or blocked. The in-memory cart still works for this page.
  }
}

/** One-line toast text for reorder lines that could not be fully restored. */
export function summariseUnavailable(unavailable = []) {
  // `lens_unavailable` lines WERE added — frame only — so they are reported
  // separately from what could not go in at all.
  const frameOnly = unavailable.filter((u) => u.reason === 'lens_unavailable');
  const missing = unavailable.filter((u) => u.reason !== 'lens_unavailable');
  const sentences = [];
  if (missing.length) {
    const parts = missing.map((u) => {
      if (u.reason === 'limited_stock')
        return `${u.name} (only ${u.added} of ${u.requested} in stock)`;
      if (u.reason === 'out_of_stock') return `${u.name} (out of stock)`;
      return `${u.name} (no longer available)`;
    });
    sentences.push(`Not added: ${parts.join(', ')}.`);
  }
  if (frameOnly.length) {
    sentences.push(
      `Added without lenses: ${frameOnly.map((u) => u.name).join(', ')} — ` +
        'the lenses you chose before are no longer offered. Use "Change lenses" in your cart to pick new ones.',
    );
  }
  return sentences.join(' ');
}

export const CartProvider = ({ children }) => {
  const [items, setItems] = useState([]);
  const [cartId, setCartId] = useState(null);
  // The server's fully-computed cart: subtotal, discount, VAT, total, and any
  // applied promo. `null` for a guest cart, which has no server counterpart.
  const [cartView, setCartView] = useState(null);
  const [error, setError] = useState('');
  // A confirmation for a successful add. Every "Add to Cart" button across
  // the storefront (shop grid, featured products, search, similar products,
  // compare) fired addToCart and changed nothing visible on success — no
  // toast, no button state, nothing but a badge count that was easy to miss
  // mid-scroll. Centralised here, the same way the error toast below already
  // is, so fixing it once covers every one of those buttons rather than
  // patching five separate components the same way five separate times.
  const [addedNotice, setAddedNotice] = useState('');
  // Starts true. Both carts arrive asynchronously — the guest cart from
  // localStorage after mount, the account cart from the API — so `items` is
  // briefly `[]` for a customer who has one. Without this, any consumer that
  // renders an empty state shows it to everyone on first paint.
  const [loading, setLoading] = useState(true);
  const { user, loading: authLoading } = useAuth();
  // Effects key on the id, not the user object: Supabase hands out a NEW user
  // object on every token refresh (`onAuthStateChange` → TOKEN_REFRESHED), and
  // keying on the object reloaded — and re-merged — the cart each time.
  const userId = user?.id ?? null;

  /** Apply a `Cart` response — every mutation returns the full, current cart. */
  function applyCart(cart) {
    setCartId(cart?.cartId ?? null);
    setItems((cart?.items ?? []).map(apiItemToCartItem));
    // Every cart endpoint returns the money alongside the lines. Dropping it
    // here is what left each consumer re-deriving the total for itself.
    setCartView(cart ?? null);
  }

  // Guards the merge below. A ref, not state, because it must be read and
  // written synchronously inside the effect — a state flag would still be
  // stale on a second invocation in the same tick, which is exactly the
  // double-fire we are defending against (React 18 StrictMode runs effects
  // twice in development).
  const mergingRef = useRef(false);

  // Distinguishes "not signed in yet" from "just signed out" — the effect below
  // sees `user == null` in both cases, but only the second should empty a cart.
  const wasAuthedRef = useRef(false);

  // Restore the guest cart after mount rather than in the initial state, so
  // the server-rendered HTML and the first client render agree. Reading
  // localStorage during render would hydrate a different tree than the server
  // sent.
  //
  // Waits for the auth session to resolve first. AuthContext starts with
  // `user === null` while it restores the session, so deciding "guest" on the
  // first render flipped `loading` to false with an empty cart for a signed-in
  // customer — a flash of "Your cart is empty" before their cart arrived.
  const hydratedRef = useRef(false);
  useEffect(() => {
    if (hydratedRef.current || authLoading) return;
    hydratedRef.current = true;
    if (userId) return; // an authenticated cart comes from the server instead
    const stored = readGuestCart();
    if (stored.length > 0) setItems(stored);
    setLoading(false);
  }, [userId, authLoading]);

  // Persist every guest-cart change. Skipped while signed in: that cart is the
  // server's, and mirroring it here would resurrect stale lines after sign-out.
  useEffect(() => {
    if (!hydratedRef.current || userId) return;
    writeGuestCart(items);
  }, [items, userId]);

  // Load the server cart on sign-in; clear it on sign-out. Auth state comes
  // from AuthContext rather than a second Supabase session listener.
  useEffect(() => {
    if (authLoading) return;
    if (!userId) {
      // Only clear on an actual sign-out. This branch also runs on first mount
      // for every signed-out visitor, and clearing there wiped the guest cart
      // that had just been restored from storage — the persist effect then
      // wrote the empty result back, so the cart never survived a reload.
      if (wasAuthedRef.current) {
        wasAuthedRef.current = false;
        setItems([]);
        setCartView(null);
        writeGuestCart([]);
      }
      setCartId(null);
      mergingRef.current = false;
      return;
    }
    wasAuthedRef.current = true;
    setLoading(true);

    let cancelled = false;

    /**
     * Hand the guest cart over at sign-in.
     *
     * Orders require an account, so the customer who fills a cart signed out
     * has to sign in to check out — the one moment this cart matters most.
     * Previously that sign-in replaced local state with the server cart and
     * the guest lines were silently gone, losing the order at the last step.
     *
     * Lines are pushed one at a time rather than in parallel: `addItem`
     * returns the whole recomputed cart, and concurrent writes to the same
     * cart race on the line-merge rule the API owns. Sequential is slower and
     * correct, and a guest cart is a handful of items.
     *
     * A failed line is logged and skipped rather than aborting: arriving with
     * three of four items beats arriving with none. The server cart is applied
     * either way, so what the customer sees is always what the server holds.
     */
    async function loadAndMerge() {
      // Storage, not React state: `items` can already reflect the SERVER's
      // cart by the time this runs (a concurrent `applyCart` call can win the
      // race), and that is not an unmerged guest cart — re-adding it here
      // silently doubled every line's quantity on a plain page reload/nav.
      // `writeGuestCart` never writes while signed in, so storage is the one
      // reliable signal that these lines genuinely predate this sign-in.
      const stored = readGuestCart();
      const shouldMerge = stored.length > 0 && !mergingRef.current;

      if (shouldMerge) {
        mergingRef.current = true;
        // Clear before the requests, not after. A merge that fails halfway
        // must not leave lines that a later sign-in would add a second time —
        // losing a line is recoverable, silently doubling an order is not.
        writeGuestCart([]);
        for (const line of stored) {
          if (cancelled) return;
          try {
            await api.cart.addItem({
              productId: line.productId ?? line.id,
              quantity: line.quantity ?? 1,
              // Carry the line's configuration across. Without it, a guest who
              // configured two different lens options on the same frame has
              // both lines merged into one on sign-in — the API keys a line on
              // (product, lens_option), so dropping it here collapses them.
              lensOption: line.lensOption,
              // The lens configurator choice (ids only — the server prices it).
              lens: line.lensSelection,
            });
          } catch (err) {
            console.error('Cart merge: could not carry over a line:', err);
          }
        }
      }

      try {
        const cart = await api.cart.get();
        if (!cancelled) applyCart(cart);
      } catch (err) {
        if (!cancelled) console.error('Cart load error:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadAndMerge();

    return () => {
      cancelled = true;
    };
  }, [userId, authLoading]);

  /**
   * Re-read the server cart. Checkout empties the cart server-side inside
   * `place_order`, but nothing told this context — the header badge kept the
   * old count until a full reload. No-op for a guest (no server cart).
   */
  const refresh = async () => {
    if (!userId) return;
    try {
      applyCart(await api.cart.get());
    } catch (err) {
      console.error('Cart refresh error:', err);
    }
  };

  const addToCart = async (product) => {
    if (user) {
      try {
        // The API owns availability, quantity bounds and the line-merge rule,
        // and returns the recomputed cart — no second round-trip to reload.
        const cart = await api.cart.addItem({
          productId: product.id,
          quantity: product.quantity ?? 1,
          lensOption: product.lensOption,
          lens: product.lensSelection,
        });
        applyCart(cart);
        setError('');
        setAddedNotice(`${product.title || 'Item'} added to your cart.`);
      } catch (err) {
        console.error('addItem error:', err);
        setError(customerErrorMessage(err, 'Could not add that item to your cart.'));
      }
    } else {
      // Guest — in-memory only, and not carried over at sign-in: the sign-in
      // effect above replaces local state with the server cart, so a guest who
      // fills a cart and then logs in to check out loses it. Orders require an
      // account, so this is worth a proper merge (push local lines through
      // api.cart.addItem before applying the server cart) — tracked separately.
      // M-2 FIX: include the variant (lens option) in the match key so the same
      // frame with different lens options is not collapsed into one cart item.
      setItems((prev) => {
        const variantKey = product.variant ?? '';
        const existing = prev.find(
          (i) => (i.productId ?? i.id) === product.id && (i.variant ?? '') === variantKey,
        );
        if (existing) {
          return prev.map((i) =>
            (i.productId ?? i.id) === product.id && (i.variant ?? '') === variantKey
              ? { ...i, quantity: Math.min(100, i.quantity + (product.quantity ?? 1)) }
              : i,
          );
        }
        return [
          ...prev,
          {
            ...product,
            // The line id has to include the variant. Matching on
            // (product, variant) above keeps two lens configurations of the
            // same frame as separate lines — but storing both under the raw
            // product id gave them the SAME id, so `updateQuantity`/
            // `removeItem`, which look a line up by id, would always act on
            // whichever came first.
            id: `${product.id}:${encodeURIComponent(variantKey || 'default')}`,
            // Keep the real product id for the sign-in merge, which posts
            // `productId` to the API.
            productId: product.id,
            lensOption: product.lensOption,
            // Lens choice: ids for the sign-in merge, priced copy for display
            // (the PDP already folded the lens price into `price`).
            lensSelection: product.lensSelection,
            lens: product.lens ?? null,
            // Same ceiling the API enforces, so a guest cannot build a line
            // locally that the server will refuse to take at sign-in.
            quantity: Math.min(100, product.quantity ?? 1),
          },
        ];
      });
      setAddedNotice(`${product.title || 'Item'} added to your cart.`);
    }
  };

  // Auto-dismiss the confirmation — unlike the error toast, which stays until
  // the customer dismisses it (a rejected add needs their attention), a
  // successful add is not something they need to act on.
  useEffect(() => {
    if (!addedNotice) return;
    const timer = setTimeout(() => setAddedNotice(''), 3000);
    return () => clearTimeout(timer);
  }, [addedNotice]);

  const updateQuantity = async (id, delta) => {
    const item = items.find((i) => i.id === id);
    if (!item) return;
    // Same 1–100 bounds the API enforces, so a guest line can never grow past
    // what the server will accept when it is merged at sign-in.
    const newQty = Math.min(100, Math.max(1, item.quantity + delta));
    if (user) {
      try {
        const cart = await api.cart.updateItem(id, { quantity: newQty });
        applyCart(cart);
        setError('');
      } catch (err) {
        console.error('updateItem error:', err);
        setError(customerErrorMessage(err, 'Could not update that item.'));
      }
    } else {
      setItems((prev) => prev.map((i) => (i.id === id ? { ...i, quantity: newQty } : i)));
    }
  };

  const removeItem = async (id) => {
    if (user) {
      try {
        const cart = await api.cart.removeItem(id);
        applyCart(cart);
        setError('');
      } catch (err) {
        console.error('removeItem error:', err);
        setError(customerErrorMessage(err, 'Could not remove that item.'));
      }
    } else {
      setItems((prev) => prev.filter((i) => i.id !== id));
    }
  };

  /**
   * Apply a promo code to the signed-in customer's cart.
   *
   * Goes through the API so the code lands on the SERVER cart, which is what
   * makes it survive to checkout: `place_order` takes the code and recomputes
   * the discount itself, and the cart view the API returns carries the
   * resulting `discountKes`/`vatKes`/`totalKes`.
   *
   * The cart page used to validate the code in the browser instead — reading
   * `promo_codes` straight from Supabase and subtracting the discount from a
   * locally computed total. The server never heard about it, so the order was
   * placed at full price while the cart showed a saving.
   *
   * Throws so the caller can surface the API's own message ("This promo code
   * has expired", "…usage limit"), which is more use than a single catch-all.
   */
  const applyPromo = async (code) => {
    if (!user) throw new Error('Sign in to use a promo code.');
    const cart = await api.cart.applyPromo({ code });
    applyCart(cart);
    setError('');
    return cart;
  };

  /**
   * "Change lenses" on a cart line. `choice` is the LensConfigurator report
   * (`{ selection, view, lensPriceKes }`) or null for the frame as sold.
   *
   * Signed in: `PATCH /cart/items/:id/lens` — the server validates and prices
   * the choice and returns the recomputed cart. Throws so the dialog can show
   * the reason and stay open. Guest: the line is updated locally (the PDP's
   * own approach), swapping the old lens price for the new one.
   */
  const changeLenses = async (id, choice) => {
    if (user) {
      const cart = await api.cart.updateItemLens(id, { lens: choice?.selection ?? null });
      applyCart(cart);
      setError('');
      setAddedNotice('Lenses updated.');
      return cart;
    }
    setItems((prev) =>
      prev.map((i) => {
        if (i.id !== id) return i;
        const oldLensKes = Number(i.lens?.lensPriceKes ?? 0);
        const newLensKes = Number(choice?.lensPriceKes ?? 0);
        const view = choice?.view ?? null;
        return {
          ...i,
          price: String(Number(i.price) - oldLensKes + newLensKes),
          lens: view,
          lensSelection: choice?.selection,
          variant: [describeLens(view), formatLensOption(i.lensOption)].filter(Boolean).join(' · '),
        };
      }),
    );
    setAddedNotice('Lenses updated.');
    return null;
  };

  /** Remove the applied promo from the signed-in customer's cart. */
  const clearPromo = async () => {
    if (!user) return null;
    const cart = await api.cart.clearPromo();
    applyCart(cart);
    setError('');
    return cart;
  };

  /**
   * "Buy again" (SPEC-06 R10): copies an order's still-available lines into
   * the signed-in customer's cart via `POST /orders/:id/reorder`, then reports
   * through the same toasts every other cart mutation uses — the success toast
   * for what went in, the error toast (which stays until dismissed) for what
   * could not. Returns the API result so the caller can navigate on success.
   */
  const reorder = async (orderId) => {
    if (!user) throw new Error('Sign in to reorder.');
    const result = await api.orders.reorder(orderId);
    applyCart(result.cart);
    setError(summariseUnavailable(result.unavailable));
    if (result.added > 0) {
      setAddedNotice(
        `${result.added} item${result.added === 1 ? '' : 's'} from your order added to your cart.`,
      );
    } else {
      setAddedNotice('');
    }
    return result;
  };

  const cartCount = items.reduce((count, item) => count + item.quantity, 0);

  return (
    <CartContext.Provider
      value={{
        items,
        addToCart,
        updateQuantity,
        removeItem,
        applyPromo,
        clearPromo,
        changeLenses,
        reorder,
        cartCount,
        cartId,
        cartView,
        error,
        loading,
        refresh,
      }}
    >
      {children}
      {/*
        Both toasts render from one fixed, centered stack — rendering them
        here rather than in each consumer means every surface that calls
        addToCart/updateQuantity/removeItem is covered by both, success and
        failure, from one place instead of five call sites each doing their
        own (or, as it was, none of them doing it at all).
      */}
      {(error || addedNotice) && (
        <div className="fixed bottom-4 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 flex-col items-center gap-2">
          {/*
            The API owns availability and quantity bounds, so a rejected cart
            mutation is the only signal the customer gets that (say) stock ran
            out. Stays until dismissed — a failure needs their attention, not
            a fixed number of seconds' worth of it.
          */}
          {error && (
            <div
              role="alert"
              className="flex items-center gap-3 rounded-lg bg-red-600 px-4 py-3 text-sm text-white shadow-lg"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError('')}
                aria-label="Dismiss"
                className="shrink-0 text-lg leading-none opacity-80 hover:opacity-100"
              >
                &times;
              </button>
            </div>
          )}
          {/*
            The success counterpart to the error toast above. Every "Add to
            Cart" button across the storefront called `addToCart` and changed
            nothing visible on success — no toast, no button state, just a
            badge count easy to miss mid-scroll. This is set inside
            `addToCart` itself (both branches, above), so fixing it here
            covers every one of those buttons at once. Auto-dismisses, unlike
            the error above, since there's nothing here the customer needs to
            act on.
          */}
          {addedNotice && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg bg-green-600 px-4 py-3 text-sm text-white shadow-lg"
            >
              <svg
                className="h-4 w-4 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
              <span>{addedNotice}</span>
            </div>
          )}
        </div>
      )}
    </CartContext.Provider>
  );
};
