'use client';

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { resolveImageUrl } from '@/lib/product-image';
import { describeLens } from '@/lib/lenses';
import { customerErrorMessage } from '@/lib/errors';
import { newRequestId } from '@/lib/request-id';
import { outcomeUnknown } from '@/lib/request-outcome';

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

/** What `POST /cart/items` is told about a guest line at sign-in. */
function guestLineInput(line) {
  return {
    productId: line.productId ?? line.id,
    quantity: line.quantity,
    // The line's configuration. Without it, a guest who configured two
    // different lens options on the same frame has both lines merged into one
    // on sign-in: the API keys a line on (product, lens_option).
    lensOption: line.lensOption,
    // The lens configurator choice (ids only, the server prices it).
    lens: line.lensSelection,
  };
}

/**
 * The line with the request id it is sent under at sign-in, stored with it. So
 * the next page load, or a second open tab, sends it under the same id and it
 * reaches the account cart once. A line that has changed since is another add
 * and gets another id, or the change would be taken for a repeat and lost.
 */
function withRequestId(line) {
  const input = JSON.stringify(guestLineInput(line));
  if (line.request?.input === input) return line;
  return { ...line, request: { id: newRequestId(), input } };
}

function readGuestCart() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GUEST_CART_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    // Lines stored by an older version can lack a quantity, which made every
    // total on the cart page "NaN".
    return parsed.map((line) => ({
      ...line,
      quantity: Math.min(100, Math.max(1, Math.trunc(Number(line.quantity)) || 1)),
    }));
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
    else window.localStorage.setItem(GUEST_CART_KEY, JSON.stringify(items.map(withRequestId)));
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

/** Pause before an add whose answer was lost is sent again. */
const RESEND_AFTER_MS = 1000;

/** The most units of one line, as the API enforces it. */
const MAX_UNITS = 100;

const clampQuantity = (n) => Math.min(MAX_UNITS, Math.max(1, n));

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
  // The account cart could not be read. Without it a failed load looked like
  // an empty cart, on the cart page and at checkout.
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadRun, setLoadRun] = useState(0);
  // Names of guest lines that did not reach the account cart yet.
  const [waitingLines, setWaitingLines] = useState([]);
  // Line id -> quantity asked for but not yet confirmed by the server.
  const [wanted, setWanted] = useState({});
  const [removing, setRemoving] = useState({});
  const { user, loading: authLoading } = useAuth();
  // Effects key on the id, not the user object: Supabase hands out a NEW user
  // object on every token refresh (`onAuthStateChange` → TOKEN_REFRESHED), and
  // keying on the object reloaded — and re-merged — the cart each time.
  const userId = user?.id ?? null;

  // The latest values, for work that runs after an await.
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const cartRef = useRef(null); // the last `Cart` the API returned
  const wantedRef = useRef({});
  const itemsRef = useRef(items);

  /** The one way lines are changed, so `itemsRef` always has the latest. */
  function showItems(next) {
    itemsRef.current = next;
    setItems(next);
  }

  /** Apply a `Cart` response — every mutation returns the full, current cart. */
  function applyCart(cart) {
    cartRef.current = cart ?? null;
    setCartId(cart?.cartId ?? null);
    showItems((cart?.items ?? []).map(apiItemToCartItem));
    // Every cart endpoint returns the money alongside the lines. Dropping it
    // here is what left each consumer re-deriving the total for itself.
    setCartView(cart ?? null);
    setLoadFailed(false);
  }

  // Account-cart calls run one at a time. Each answer is the whole cart, so two
  // in flight could land in the wrong order and put an older cart on screen; it
  // also makes an add wait for the cart (and the guest lines) to arrive first.
  const queueRef = useRef(Promise.resolve());
  function enqueue(task) {
    const run = queueRef.current.then(task);
    queueRef.current = run.catch(() => {});
    return run;
  }

  // Request ids of adds the server has not confirmed: what was sent -> its id.
  // Dropped by the next change to the cart and by an order: the customer has
  // seen by then what is in it, and adding the same again means more of it.
  const unconfirmedRef = useRef(new Map());

  /**
   * Send an add so that it counts once, however often it takes. When the answer
   * is lost (time-out, 5xx) the same request goes out again under the same id,
   * so the server does it now or says that it already has. Without an answer to
   * that either, the id is kept for the customer's next press of the button.
   *
   * @param {string} what Identifies the add. Anything that would make it a
   *   different one (another lens, another quantity) must be part of it.
   * @param {(answer: any) => boolean} [isIn] Whether the cart that came back has
   *   it, asked when the API does not say so itself (`repeat`). An earlier press
   *   may have gone in and left again since (ordered or removed on another
   *   device); then this press is a new add.
   * @returns what `send` answered. Throws when nothing was added, or, with
   *   `unconfirmed` set, when nobody can tell yet.
   */
  async function addOnce(what, title, send, isIn) {
    const ids = unconfirmedRef.current;
    const pressedAgain = ids.has(what);
    const requestId = ids.get(what) ?? newRequestId();
    ids.set(what, requestId);

    let answer;
    try {
      answer = await send(requestId).catch(async (err) => {
        if (!outcomeUnknown(err)) throw err;
        await new Promise((resolve) => setTimeout(resolve, RESEND_AFTER_MS));
        return send(requestId);
      });
    } catch (err) {
      if (!outcomeUnknown(err)) throw err;
      // It may have gone in, so show the cart as it is once it can be read.
      void readCart();
      throw Object.assign(
        new Error(
          `We could not confirm that ${title} was added to your cart. ` +
            'Please try again in a moment. It will not be added twice.',
          { cause: err },
        ),
        { unconfirmed: true },
      );
    }
    ids.delete(what);
    const gone = pressedAgain && isIn && !(answer.repeat?.inCart ?? isIn(answer));
    return gone ? addOnce(what, title, send) : answer;
  }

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
    if (stored.length > 0) showItems(stored);
    setLoading(false);
  }, [userId, authLoading]);

  // Lets an add made in the first moment of a page wait until it is known whose
  // cart it belongs to. It used to go into the guest cart, which the stored or
  // the account cart then replaced: "added to your cart", and gone.
  const sessionKnownRef = useRef(null);
  if (!sessionKnownRef.current) {
    let resolve;
    const promise = new Promise((done) => {
      resolve = done;
    });
    sessionKnownRef.current = { promise, resolve };
  }
  // After the restore effect above, so the stored lines are already in place.
  useEffect(() => {
    if (!authLoading) sessionKnownRef.current.resolve();
  }, [authLoading]);

  // Persist every guest-cart change. Skipped while signed in: that cart is the
  // server's, and mirroring it here would resurrect stale lines after sign-out.
  useEffect(() => {
    if (!hydratedRef.current || userId) return;
    writeGuestCart(items);
  }, [items, userId]);

  /**
   * Hand the guest cart over at sign-in.
   *
   * Orders require an account, so the customer who fills a cart signed out has
   * to sign in to check out — the one moment this cart matters most.
   *
   * A line leaves the browser's storage only once the account cart has it. It
   * is stored with its request id (`withRequestId`), so if the answer is lost,
   * or the tab is closed, the next load sends it again and it counts once.
   *
   * One at a time, not in parallel: concurrent writes to the same cart race on
   * the line-merge rule the API owns.
   */
  async function mergeGuestLines(isCurrent) {
    const kept = [];
    const unavailable = [];
    // Stored by an older version of this page, a line may have no id yet.
    let left = readGuestCart().map(withRequestId);
    // Not once signed out: that cleared the stored cart on purpose.
    const save = () => {
      if (isCurrent()) writeGuestCart([...kept, ...left]);
    };
    if (left.length > 0) save();

    while (left.length > 0 && isCurrent()) {
      const line = left[0];
      const name = line.title || 'Item';
      const what = `merge:${line.id}`;
      unconfirmedRef.current.set(what, line.request.id);
      const send = (input) =>
        addOnce(what, name, (requestId) => api.cart.addItem(input, requestId));

      let stop = false;
      let failure = null;
      try {
        cartRef.current = await send(guestLineInput(line));
      } catch (err) {
        failure = err;
      }
      // Lenses that are no longer offered: the frame still goes in, and the
      // customer is told, as "Buy again" does.
      if (line.lensSelection && /^(LENS|PRESCRIPTION)_/.test(failure?.code ?? '')) {
        try {
          cartRef.current = await send({ ...guestLineInput(line), lens: undefined });
          failure = null;
          unavailable.push({ name, reason: 'lens_unavailable' });
        } catch (err) {
          failure = err;
        }
      }
      if (failure?.status === 404) {
        unavailable.push({ name, reason: 'unavailable' });
      } else if (failure) {
        console.error('Cart merge: could not carry over a line:', failure);
        stop = Boolean(failure.unconfirmed) || failure.status === 429;
        if (!stop) kept.push(line);
      }
      if (!stop) left = left.slice(1);
      save();
      if (stop) break;
    }
    return { waiting: [...kept, ...left].map((line) => line.title || 'Item'), unavailable };
  }

  // Load the server cart on sign-in; clear it on sign-out. Auth state comes
  // from AuthContext rather than a second Supabase session listener.
  useEffect(() => {
    if (authLoading) return undefined;
    if (!userId) {
      // Only clear on an actual sign-out. This branch also runs on first mount
      // for every signed-out visitor, and clearing there wiped the guest cart
      // that had just been restored from storage — the persist effect then
      // wrote the empty result back, so the cart never survived a reload.
      if (wasAuthedRef.current) {
        wasAuthedRef.current = false;
        cartRef.current = null;
        unconfirmedRef.current.clear();
        wantedRef.current = {};
        showItems([]);
        setCartView(null);
        setWaitingLines([]);
        setWanted({});
        setLoadFailed(false);
        setLoading(false);
        writeGuestCart([]);
      }
      setCartId(null);
      return undefined;
    }
    wasAuthedRef.current = true;
    setLoading(true);
    setLoadFailed(false);

    let cancelled = false;
    const isCurrent = () => !cancelled;

    void enqueue(async () => {
      if (!isCurrent()) return;
      try {
        cartRef.current = await api.cart.get();
        const { waiting, unavailable } = await mergeGuestLines(isCurrent);
        if (!isCurrent()) return;
        applyCart(cartRef.current);
        setWaitingLines(waiting);
        if (unavailable.length > 0) setError(summariseUnavailable(unavailable));
      } catch (err) {
        console.error('Cart load error:', err);
        if (isCurrent()) setLoadFailed(true);
      } finally {
        if (isCurrent()) setLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
    // `mergeGuestLines` and `applyCart` read refs and setters only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, authLoading, loadRun]);

  const dropWaitingLines = () => {
    writeGuestCart([]);
    setWaitingLines([]);
  };

  /** "Try again": read the account cart, and move any waiting guest lines. */
  const reload = () => setLoadRun((n) => n + 1);

  /** Re-read the server cart. No-op for a guest (no server cart). */
  async function readCart() {
    if (!userIdRef.current) return;
    await enqueue(async () => {
      try {
        applyCart(await api.cart.get());
      } catch (err) {
        console.error('Cart refresh error:', err);
      }
    });
  }

  /**
   * An order was placed. Checkout empties the cart server-side inside
   * `place_order`, but nothing told this context — the header badge kept the
   * old count until a full reload.
   */
  const refresh = () => {
    unconfirmedRef.current.clear();
    return readCart();
  };

  /**
   * Add a product. Resolves to true once it is in the cart, or false when it is
   * not (the reason is already on screen, in the error toast below). Callers
   * must look at the answer before they say or do anything that relies on it.
   */
  const addToCart = async (product) => {
    await sessionKnownRef.current.promise;
    const title = product.title || 'Item';
    if (userIdRef.current) {
      return enqueue(async () => {
        try {
          // The API owns availability, quantity bounds and the line-merge rule,
          // and returns the recomputed cart — no second round-trip to reload.
          const input = {
            productId: product.id,
            quantity: product.quantity ?? 1,
            lensOption: product.lensOption,
            lens: product.lensSelection,
          };
          const cart = await addOnce(
            `add:${JSON.stringify(input)}`,
            title,
            (requestId) => api.cart.addItem(input, requestId),
            (c) => c.items.some((i) => i.productId === product.id),
          );
          applyCart(cart);
          setError('');
          setAddedNotice(`${title} added to your cart.`);
          return true;
        } catch (err) {
          console.error('addItem error:', err);
          setAddedNotice('');
          setError(
            err?.status === 404
              ? `${title} is no longer available, so it was not added to your cart.`
              : customerErrorMessage(err, `${title} was not added to your cart. Please try again.`),
          );
          return false;
        }
      });
    }

    // Guest: kept in this browser, and handed over by the merge at sign-in.
    // M-2 FIX: include the variant (lens option) in the match key so the same
    // frame with different lens options is not collapsed into one cart item.
    const lines = itemsRef.current;
    const variantKey = product.variant ?? '';
    const existing = lines.find(
      (i) => (i.productId ?? i.id) === product.id && (i.variant ?? '') === variantKey,
    );
    const quantity = (existing?.quantity ?? 0) + (product.quantity ?? 1);
    // Refused like the API does it. The line used to stop at 100 while the
    // customer was told that everything had been added.
    if (quantity > MAX_UNITS) {
      setAddedNotice('');
      setError(`Cart quantity cannot exceed ${MAX_UNITS} items.`);
      return false;
    }
    if (existing) {
      showItems(lines.map((i) => (i === existing ? { ...i, quantity } : i)));
    } else {
      showItems([
        ...lines,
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
          quantity,
        },
      ]);
    }
    setError('');
    setAddedNotice(`${title} added to your cart.`);
    return true;
  };

  // Auto-dismiss the confirmation — unlike the error toast, which stays until
  // the customer dismisses it (a rejected add needs their attention), a
  // successful add is not something they need to act on.
  useEffect(() => {
    if (!addedNotice) return;
    const timer = setTimeout(() => setAddedNotice(''), 3000);
    return () => clearTimeout(timer);
  }, [addedNotice]);

  /**
   * A change that can safely be sent twice (it sets a value). When its answer is
   * lost the cart is read again, and `worked` says whether the change is in it.
   */
  async function changeLine(send, worked) {
    try {
      return await send();
    } catch (err) {
      // 404: the line is already gone, for example removed on another device.
      if (!outcomeUnknown(err) && err.status !== 404) throw err;
      const cart = await api.cart.get().catch(() => null);
      if (!cart) throw err;
      applyCart(cart);
      if (worked(cart)) return cart;
      throw err;
    }
  }

  function setWantedQuantity(id, quantity) {
    const next = { ...wantedRef.current };
    if (quantity === undefined) delete next[id];
    else next[id] = quantity;
    wantedRef.current = next;
    setWanted(next);
  }

  const updateQuantity = async (id, delta) => {
    if (!userIdRef.current) {
      // Same 1–100 bounds the API enforces, so a guest line can never grow past
      // what the server will accept when it is merged at sign-in.
      showItems(
        itemsRef.current.map((i) =>
          i.id === id ? { ...i, quantity: clampQuantity(i.quantity + delta) } : i,
        ),
      );
      return;
    }
    // Counted from what the customer last asked for, not from the last answer:
    // two quick taps on "+" mean two more.
    const sending = wantedRef.current[id] !== undefined;
    const current = wantedRef.current[id] ?? items.find((i) => i.id === id)?.quantity;
    if (current === undefined) return;
    const next = clampQuantity(current + delta);
    if (next === current) return;
    setWantedQuantity(id, next);
    if (sending) return; // the call below picks the new number up

    await enqueue(async () => {
      try {
        while (wantedRef.current[id] !== undefined) {
          const quantity = wantedRef.current[id];
          const cart = await changeLine(
            () => api.cart.updateItem(id, { quantity }),
            (c) => c.items.some((i) => i.id === id && i.quantity === quantity),
          );
          unconfirmedRef.current.clear();
          applyCart(cart);
          if (wantedRef.current[id] === quantity) setWantedQuantity(id, undefined);
        }
        setError('');
      } catch (err) {
        console.error('updateItem error:', err);
        setWantedQuantity(id, undefined);
        setError(
          err?.status === 404
            ? 'That item is no longer in your cart.'
            : customerErrorMessage(err, 'The quantity was not changed. Please try again.'),
        );
      }
    });
  };

  const removeItem = async (id) => {
    if (!userIdRef.current) {
      showItems(itemsRef.current.filter((i) => i.id !== id));
      return;
    }
    setRemoving((prev) => ({ ...prev, [id]: true }));
    await enqueue(async () => {
      try {
        const cart = await changeLine(
          () => api.cart.removeItem(id),
          (c) => !c.items.some((i) => i.id === id),
        );
        unconfirmedRef.current.clear();
        applyCart(cart);
        setError('');
      } catch (err) {
        console.error('removeItem error:', err);
        setError(customerErrorMessage(err, 'That item was not removed. Please try again.'));
      } finally {
        setRemoving(({ [id]: _done, ...rest }) => rest);
      }
    });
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
    const cart = await enqueue(() => api.cart.applyPromo({ code }));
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
      const cart = await enqueue(() =>
        api.cart.updateItemLens(id, { lens: choice?.selection ?? null }),
      );
      unconfirmedRef.current.clear();
      applyCart(cart);
      setError('');
      setAddedNotice('Lenses updated.');
      return cart;
    }
    showItems(
      itemsRef.current.map((i) => {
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
    const cart = await enqueue(() => api.cart.clearPromo());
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
    const result = await enqueue(() =>
      addOnce(
        `reorder:${orderId}`,
        'your order',
        (requestId) => api.orders.reorder(orderId, requestId),
        // An API that does not say so: taken as still there, never added twice.
        () => true,
      ),
    );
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

  const shownItems =
    Object.keys(wanted).length === 0
      ? items
      : items.map((i) => (wanted[i.id] === undefined ? i : { ...i, quantity: wanted[i.id] }));
  const cartCount = shownItems.reduce((count, item) => count + item.quantity, 0);

  return (
    <CartContext.Provider
      value={{
        items: shownItems,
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
        // For other global controls (the wishlist heart) whose failure would
        // otherwise be silent.
        notifyError: setError,
        loading,
        loadFailed,
        reload,
        waitingLines,
        dropWaitingLines,
        // Lines with a change on its way to the server.
        updatingLines: wanted,
        removingLines: removing,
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
        // Above the cookie notice and the compare bar, which publish their height
        // while they are open. The notice used to hide both messages from every
        // first-time visitor.
        <div
          className="fixed left-1/2 z-[70] flex w-max max-w-[90vw] -translate-x-1/2 flex-col items-center gap-2"
          style={{
            bottom:
              'calc(1rem + var(--cookie-notice-height, 0px) + var(--compare-tray-height, 0px))',
          }}
        >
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
