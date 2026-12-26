'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useCart } from '@/context/CartContext';
import { useWishlist } from '@/context/WishlistContext';
import { api } from '@/lib/api';
import { formatKesNumber } from '@optex/ui/lib/format';
import { getProductImageUrl } from '@/lib/product-image';

/**
 * Dedicated wishlist page (SPEC-10 R6). A saved product that's since been
 * discontinued renders as unavailable with a remove action — never a
 * broken row or a page-level error (an edge case the API's own
 * `WishlistItemView.product.isActive` flag exists specifically to carry).
 */
/**
 * The API already returns a single resolved `image` string (server-side
 * `images[0]`), but seed-fixture products store a `/seed/...` placeholder
 * path that only `getProductImageUrl`'s SEED_MAP knows how to turn into a
 * real asset — same resolution every other product surface applies.
 */
function resolveImage(product) {
  return getProductImageUrl({ images: product.image ? [product.image] : [] });
}

export default function WishlistPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { addToCart } = useCart();
  const { markRemoved } = useWishlist();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // False until the first answer: "0 saved items" is only said when it is true.
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(null); // { id, action: 'move' | 'remove' }

  // Keyed on the id: Supabase issues a new user object on every token refresh,
  // and a second load finishing after a removal would bring the item back.
  const userId = user?.id ?? null;

  const load = useCallback(() => {
    if (!userId) return;
    setLoading(true);
    api.wishlist
      .list()
      .then((data) => {
        setItems(data);
        setLoaded(true);
        setError('');
      })
      .catch((err) => {
        console.error('Wishlist load error:', err);
        setError('We could not load your wishlist.');
      })
      .finally(() => setLoading(false));
  }, [userId]);

  useEffect(() => {
    if (!authLoading) load();
  }, [authLoading, load]);

  async function handleRemove(productId) {
    setBusy({ id: productId, action: 'remove' });
    setError('');
    try {
      await removeSaved(productId);
    } catch (err) {
      console.error('Wishlist remove error:', err);
      setError('We could not remove that item. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function removeSaved(productId) {
    await api.wishlist.remove(productId);
    setItems((prev) => prev.filter((i) => i.productId !== productId));
    markRemoved(productId);
  }

  async function handleMoveToCart(item) {
    setBusy({ id: item.productId, action: 'move' });
    setError('');
    try {
      const added = await addToCart({
        id: item.product.id,
        title: item.product.name,
        price: String(item.product.priceKes),
        image: resolveImage(item.product),
        brand: item.product.brand ?? '',
        quantity: 1,
      });
      // Not in the cart (the message at the bottom says why): keep it here.
      if (!added) return;
      try {
        await removeSaved(item.productId);
      } catch (err) {
        // It is in the cart; a copy left in the wishlist does no harm.
        console.error('Wishlist remove after move error:', err);
      }
      router.push('/cart');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1240px] px-6 py-10 lg:py-[60px]">
      <h1 className="font-poppins text-[28px] font-bold text-[#0A0A0A] lg:text-[36px]">
        My Wishlist
      </h1>
      <p className="font-inter mt-2 text-[#717182]">
        {authLoading || (user && !loaded && !error)
          ? 'Loading your saved frames…'
          : !user
            ? 'Sign in to see your saved frames.'
            : loaded
              ? `${items.length} saved ${items.length === 1 ? 'item' : 'items'}`
              : 'Your saved frames are not shown right now.'}
      </p>

      {!authLoading && !user && (
        <div
          key="signed-out"
          className="mt-8 flex flex-col items-center justify-center rounded-[32px] border-[0.8px] border-[#D4D4D4] px-6 py-[80px] text-center"
        >
          <p className="font-inter mb-[24px] max-w-[420px] text-[16px] text-[#717182]">
            Your wishlist is tied to your account so it follows you between devices.
          </p>
          <Link
            href={`/login?redirect=${encodeURIComponent('/wishlist')}`}
            className="font-inter bg-brand-blue flex h-[44px] items-center justify-center rounded-[26843500px] px-[28px] text-[15px] font-semibold text-white transition-colors hover:bg-[#1e2361]"
          >
            Sign in
          </Link>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-6 rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-[14px] font-medium text-red-600"
        >
          <p className="m-0">{error}</p>
          {!loaded && (
            <button
              type="button"
              onClick={load}
              disabled={loading}
              className="bg-brand-blue mt-3 rounded-full px-5 py-2 text-[14px] font-semibold text-white disabled:opacity-60"
            >
              {loading ? 'Loading…' : 'Try again'}
            </button>
          )}
        </div>
      )}

      {(authLoading || (user && loading && !error)) && (
        <div
          key="loading"
          role="status"
          aria-label="Loading your wishlist"
          className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4"
        >
          {[...Array(4)].map((_, i) => (
            <div key={i} className="animate-pulse rounded-[28px] border border-[#E5E7EB] p-4">
              <div className="mb-4 h-40 rounded-[20px] bg-gray-100" />
              <div className="mb-2 h-4 w-3/4 rounded bg-gray-100" />
              <div className="h-4 w-1/2 rounded bg-gray-100" />
            </div>
          ))}
        </div>
      )}

      {user && loaded && items.length === 0 && (
        <div
          key="empty"
          className="mt-8 flex flex-col items-center justify-center rounded-[32px] border-[0.8px] border-[#D4D4D4] px-6 py-[80px] text-center"
        >
          <h2 className="font-poppins mb-[8px] text-[22px] font-semibold text-[#0A0A0A]">
            You have not saved anything yet
          </h2>
          <p className="font-inter mb-[24px] max-w-[420px] text-[16px] text-[#717182]">
            Tap the heart icon on any product while browsing to add it here.
          </p>
          <Link
            href="/shop"
            className="font-inter bg-brand-blue flex h-[44px] items-center justify-center rounded-[26843500px] px-[28px] text-[15px] font-semibold text-white transition-colors hover:bg-[#1e2361]"
          >
            Browse the shop
          </Link>
        </div>
      )}

      {user && items.length > 0 && (
        <ul key="items" className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {items.map((item) => {
            const unavailable = !item.product.isActive;
            const action = busy?.id === item.productId ? busy.action : null;
            return (
              <li
                key={item.productId}
                className="flex h-full flex-col overflow-hidden rounded-[28px] border border-[#E5E7EB] bg-white transition-shadow hover:shadow-lg"
              >
                <Link
                  href={`/product/${item.product.slug}`}
                  className="relative block bg-[#F5F5F5] p-6"
                >
                  {unavailable && (
                    <span className="absolute left-3 top-3 z-10 rounded-full bg-[#0A0A0A]/80 px-2.5 py-1 text-[12px] font-semibold text-white">
                      Unavailable
                    </span>
                  )}
                  <div className="relative mx-auto h-40 w-full">
                    <Image
                      src={resolveImage(item.product)}
                      alt={item.product.name}
                      fill
                      sizes="(min-width: 1024px) 22vw, 45vw"
                      className={`object-contain ${unavailable ? 'opacity-50' : ''}`}
                    />
                  </div>
                </Link>

                <div className="flex flex-1 flex-col p-5">
                  {item.product.brand && (
                    <span className="font-inter mb-1 text-[12px] font-bold uppercase tracking-wider text-[#717182]">
                      {item.product.brand}
                    </span>
                  )}
                  <Link
                    href={`/product/${item.product.slug}`}
                    className="font-poppins hover:text-brand-blue mb-2 text-[15px] font-bold text-[#0A0A0A]"
                  >
                    {item.product.name}
                  </Link>
                  <p className="font-poppins text-brand-blue mb-5 text-[16px] font-black">
                    KES {formatKesNumber(item.product.priceKes)}
                  </p>

                  <div className="mt-auto flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => handleMoveToCart(item)}
                      disabled={unavailable || Boolean(busy)}
                      aria-busy={action === 'move'}
                      className="font-inter bg-brand-blue rounded-full px-4 py-2.5 text-[13px] font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {unavailable
                        ? 'No longer available'
                        : action === 'move'
                          ? 'Moving…'
                          : 'Move to Cart'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(item.productId)}
                      disabled={Boolean(busy)}
                      aria-busy={action === 'remove'}
                      className="font-inter rounded-full border border-[#E5E7EB] px-4 py-2.5 text-[13px] font-bold text-[#717182] transition-colors hover:border-red-200 hover:text-[#E53935] disabled:opacity-60"
                    >
                      {action === 'remove' ? 'Removing…' : 'Remove'}
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
