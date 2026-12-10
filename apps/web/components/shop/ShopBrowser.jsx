'use client';

import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useCart } from '@/context/CartContext';
import { formatKesNumber } from '@optex/ui/lib/format';
import { getProductImageUrl } from '@/lib/product-image';
import StarRating from '@/components/ui/StarRating';
import CompareToggle from '@/components/compare/CompareToggle';
import WishlistToggle from '@/components/wishlist/WishlistToggle';
import {
  useProductFacets,
  ProductFilterSidebar,
  SortSelect,
  Pagination,
  sortProducts,
} from '@/components/shop/ProductFilters';

/** 12 = 4 rows of the 3-up grid the Shop design specifies (918px / 290px cards). */
const PAGE_SIZE = 12;

/** Facets mirrored into the query string, e.g. `/shop?brand=Ray-Ban&sort=price-asc&page=2`. */
const FACET_KEYS = ['category', 'brand', 'shape', 'gender', 'material', 'price'];
const SORT_VALUES = ['featured', 'price-asc', 'price-desc', 'name-asc'];

/**
 * The interactive half of /shop: facets, sort, pagination and add-to-cart.
 *
 * Split out of the page so `app/shop/page.jsx` can be a Server Component. The
 * catalogue now arrives as props, already fetched and cached on the server, so
 * the product grid is in the initial HTML — which is the point of Wave 4. This
 * component owns only what genuinely needs the browser: which facet is
 * selected, which page you are on, and the cart.
 *
 * There is no loading state any more. There is nothing to wait for.
 */
export default function ShopBrowser({ products, categories }) {
  const [sortBy, setSortBy] = useState('featured');
  const [page, setPage] = useState(1);
  const { addToCart, items: cartItems } = useCart();

  const { filtered, activeFilters, clearFilters, selection, applySelection, sidebarProps } =
    useProductFacets(products, categories);

  // ── URL sync ──────────────────────────────────────────────────────────────
  // Filters, sort and page live in the query string so a filtered view can be
  // shared, bookmarked, and survives Back from a product page. Read once after
  // mount rather than through `useSearchParams`: that hook would force a
  // Suspense bail-out and drop the server-rendered grid from this static page.
  const [urlReady, setUrlReady] = useState(false);
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const fromUrl = {};
    for (const key of FACET_KEYS) {
      const value = sp.get(key);
      if (value) fromUrl[key] = value;
    }
    applySelection(fromUrl);
    const sort = sp.get('sort');
    if (sort && SORT_VALUES.includes(sort)) setSortBy(sort);
    const urlPage = Number.parseInt(sp.get('page') ?? '', 10);
    if (Number.isFinite(urlPage) && urlPage > 1) setPage(urlPage);
    setUrlReady(true);
    // Mount-only by design: afterwards the state is the source of truth.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Any filter change invalidates the current page — page 4 of an unfiltered
  // catalogue is usually past the end of a filtered one. Skips the change the
  // URL itself just applied, so `?page=3` survives a reload.
  const selectionKey = FACET_KEYS.map((k) => selection[k]).join('|');
  const lastSelectionRef = useRef(null);
  useEffect(() => {
    if (!urlReady) return;
    if (lastSelectionRef.current !== null && lastSelectionRef.current !== selectionKey) setPage(1);
    lastSelectionRef.current = selectionKey;
  }, [selectionKey, urlReady]);

  useEffect(() => {
    if (!urlReady) return;
    const sp = new URLSearchParams(window.location.search);
    for (const key of FACET_KEYS) {
      if (selection[key] && selection[key] !== 'All') sp.set(key, selection[key]);
      else sp.delete(key);
    }
    if (sortBy !== 'featured') sp.set('sort', sortBy);
    else sp.delete('sort');
    if (page > 1) sp.set('page', String(page));
    else sp.delete('page');
    const qs = sp.toString();
    const next = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
    if (next !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(window.history.state, '', next);
    }
    // `selection` is represented by `selectionKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionKey, sortBy, page, urlReady]);

  const visible = sortProducts(filtered, sortBy);

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  // Clamp rather than trust `page`: the reset effect runs after render, so for
  // one frame `page` can still point past the end of a newly filtered list.
  const safePage = Math.min(page, pageCount);
  const pageItems = visible.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="mx-auto mb-12 w-full max-w-[1240px] px-6 xl:mb-[100px] xl:mt-[40px] xl:px-[16px]">
      <div className="flex flex-col xl:flex-row xl:items-start xl:gap-[40px]">
        <ProductFilterSidebar {...sidebarProps} />

        {/* Product Grid Area (Width: 918px) */}
        <section className="mt-10 flex flex-col xl:mt-0 xl:w-[918px] xl:gap-[24px]">
          {/* Top Header */}
          {/* Wraps on a phone: the count and the sort menu do not fit on one
              375px row, and the menu used to run off the right edge. */}
          <div className="flex flex-wrap items-center justify-between gap-3 xl:h-[36px] xl:w-[918px]">
            <span
              className="flex items-center whitespace-nowrap text-[#717182] xl:h-[24px]"
              style={{
                fontFamily: 'var(--font-montserrat), sans-serif',
                fontSize: '16px',
                lineHeight: '24px',
              }}
            >
              {visible.length === 0
                ? 'No products'
                : pageCount > 1
                  ? `Showing ${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(safePage * PAGE_SIZE, visible.length)} of ${visible.length} products`
                  : `Showing ${visible.length} ${visible.length === 1 ? 'product' : 'products'}`}
            </span>

            {/* The design leaves an empty slot at this corner; sort fills it. */}
            <SortSelect value={sortBy} onChange={setSortBy} />
          </div>

          {visible.length === 0 && (
            <div className="flex flex-col items-center justify-center rounded-[32px] border-[0.8px] border-[#D4D4D4] px-6 py-[80px] text-center xl:w-[918px]">
              <h2 className="font-poppins mb-[8px] text-[22px] font-semibold text-[#0A0A0A]">
                No frames match these filters
              </h2>
              <p className="font-inter mb-[24px] max-w-[420px] text-[16px] text-[#717182]">
                {products.length === 0
                  ? 'Our collection is being updated. Please check back shortly.'
                  : 'Try widening your search — removing the price band usually helps most.'}
              </p>
              {activeFilters > 0 && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="font-inter bg-brand-blue flex h-[44px] items-center justify-center rounded-[26843500px] px-[28px] text-[15px] font-semibold text-white transition-colors hover:bg-[#1e2361]"
                >
                  Clear all filters
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:w-[918px] xl:grid-cols-3 xl:gap-[24px]">
            {pageItems.map((product, index) => {
              // Sums every cart line for this product regardless of variant,
              // matching how CartContext itself matches a line back to a
              // product (`i.productId ?? i.id`) — a customer who added a
              // colour variant from the PDP should still see the total here,
              // not just a variant-less count.
              const qtyInCart = cartItems.reduce(
                (sum, i) => ((i.productId ?? i.id) === product.id ? sum + i.quantity : sum),
                0,
              );
              return (
                <div
                  key={product.id}
                  className="group relative flex w-full flex-col overflow-hidden border-[#D4D4D4] bg-[#FFFFFF] transition-shadow duration-300 hover:shadow-lg xl:h-[480px] xl:w-[290px]"
                  style={{
                    borderRadius: '32px',
                    borderWidth: '0.8px',
                  }}
                >
                  {/* Image Box. `aspect-square` gives this a real height below
                    `xl:` — without it, the box had no height at all outside
                    the `xl:h-[288.4px]` class, and since the <Image> inside
                    uses `fill` (position: absolute, contributes nothing to
                    parent height), the whole box — and every product photo
                    on the page — collapsed to 0px on any screen under
                    1280px. `xl:aspect-auto` hands back to the fixed desktop
                    height once there's room for one. */}
                  <div className="relative flex aspect-square w-full shrink-0 items-center justify-center bg-[#F5F5F5] xl:aspect-auto xl:h-[288.4px]">
                    <CompareToggle
                      product={product}
                      image={getProductImageUrl(product)}
                      className="absolute left-4 top-4 z-10"
                    />
                    <WishlistToggle
                      productId={product.id}
                      // 16px (compare's left) + 44px (its new touch-target
                      // width) + 8px minimum gap = 68px, so growing compare to
                      // meet the 44×44 minimum doesn't run it into this.
                      className="absolute left-[68px] top-4 z-10"
                    />
                    {/* Frame-shape pill — omitted rather than guessed when the
                  product has no shape set, so the card never labels an
                  eyeglass frame "Sunglasses". */}
                    {product.frame_shape && (
                      <div className="absolute right-[16px] top-[16px] z-10 flex items-center justify-center rounded-[20px] bg-white px-[12px] py-[6px] shadow-sm">
                        <span className="font-inter text-brand-blue text-[12px] font-medium capitalize">
                          {product.frame_shape}
                        </span>
                      </div>
                    )}

                    <Link
                      href={`/product/${product.slug}`}
                      className="relative block h-full w-full overflow-hidden"
                    >
                      <Image
                        src={getProductImageUrl(product, undefined, '400')}
                        alt={product.name}
                        fill
                        sizes="(min-width: 1280px) 22vw, 45vw"
                        // First row (and most of the second, across
                        // breakpoints) — this page's Largest Contentful Paint
                        // is almost certainly one of these, and Next lazy-loads
                        // <Image> by default.
                        priority={index < 4}
                        className="object-contain transition-transform duration-500 group-hover:scale-105"
                      />
                    </Link>
                  </div>

                  {/* Content Area. `mx-4 mt-4` is the mobile-first base — this
                    div had no spacing at all outside `xl:`, so text sat flush
                    against the card's edge below 1280px. */}
                  <div className="mx-4 mb-4 mt-4 flex flex-col xl:mx-[24.8px] xl:mb-0 xl:mt-[24px] xl:w-[240.4px]">
                    {/* Row 1: Title & Brand. The title used to be a hardcoded
                      xl:w-[135px] truncate with no way to see the cut-off
                      name — most of the real catalogue ("Full Rim Rectangle
                      Classic Eyeglasses — Brown/Blue") lost most of its name.
                      `min-w-0 flex-1` lets it use whatever space is actually
                      available instead of a desktop-tuned pixel width, and
                      `title=` gives a hover tooltip with the rest. */}
                    <div className="flex items-start justify-between gap-2 xl:h-[27px] xl:w-[240.4px]">
                      <h3
                        title={product.name}
                        className="font-poppins group-hover:text-brand-blue min-w-0 flex-1 truncate font-semibold text-[#000000] transition-colors xl:text-[18px] xl:leading-[27px] xl:tracking-[-0.2px]"
                      >
                        {product.name}
                      </h3>
                      <span
                        className="text-brand-blue shrink-0 truncate text-right uppercase xl:h-[21px] xl:w-[57px]"
                        style={{
                          fontFamily: 'var(--font-montserrat), sans-serif',
                          fontSize: '14px',
                          lineHeight: '21px',
                        }}
                      >
                        {product.brand || '—'}
                      </span>
                    </div>

                    {/* F-11: the rating, finally visible outside the PDP. Renders
                      nothing for an unrated product — a row of empty stars reads
                      as "rated badly" rather than "not yet rated". */}
                    <StarRating
                      rating={product.rating_avg}
                      count={product.rating_count}
                      className="mt-1.5 xl:mt-[6px]"
                    />

                    {/* Row 2: Description */}
                    <div className="mt-2 xl:mt-[8px] xl:h-[42px] xl:w-[240.4px]">
                      <p
                        className="font-inter line-clamp-2 text-[#717182]"
                        style={{ fontSize: '14px', lineHeight: '21px' }}
                      >
                        {product.description ||
                          'Premium quality sunglasses designed for maximum comfort and style.'}
                      </p>
                    </div>

                    {/* Row 3: Price & Action */}
                    <div className="mt-4 flex items-center justify-between xl:mt-[24px] xl:h-[41px] xl:w-[240.4px]">
                      {/* Price Block */}
                      <div className="text-brand-blue flex items-baseline gap-[4px] xl:mt-[0.8px] xl:h-[33px] xl:w-[101px]">
                        <span
                          className="text-[12px] font-bold uppercase"
                          style={{
                            fontFamily: 'var(--font-poppins), sans-serif',
                            lineHeight: '33px',
                          }}
                        >
                          KES
                        </span>
                        <span
                          className="text-[22px] font-bold"
                          style={{
                            fontFamily: 'var(--font-poppins), sans-serif',
                            lineHeight: '33px',
                          }}
                        >
                          {formatKesNumber(product.price_kes, { precise: false })}
                        </span>
                      </div>

                      {/* Button. Had no base sizing at all outside `xl:` — on
                        mobile it shrank to whatever its padding-less content
                        demanded, well under the 44px touch-target minimum.
                        `h-11` (44px) is the mobile-first base and the new
                        `xl:` height; width/radius stay desktop-specific. */}
                      <div className="relative">
                        {/* Clicking "Add to Cart" again after the first click
                          changed nothing visible on the card itself — only
                          the header badge moved, easy to miss mid-scroll.
                          This mirrors it right where the click happened. */}
                        {qtyInCart > 0 && (
                          <span
                            aria-hidden="true"
                            className="bg-brand-blue absolute -right-2 -top-2 z-10 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold text-white shadow-sm"
                          >
                            {qtyInCart}
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={
                            product.available_stock !== null && Number(product.available_stock) <= 0
                          }
                          onClick={() =>
                            addToCart({
                              id: product.id,
                              title: product.name,
                              price: String(product.price_kes),
                              image: getProductImageUrl(product),
                              quantity: 1,
                            })
                          }
                          aria-label={
                            qtyInCart > 0
                              ? `Add another ${product.name} to cart — ${qtyInCart} already in cart`
                              : `Add ${product.name} to cart`
                          }
                          className="flex h-11 items-center justify-center rounded-full bg-[#E53935] px-5 text-white transition-all hover:bg-[#D32F2F] active:scale-95 disabled:cursor-not-allowed disabled:bg-[#9CA3AF] xl:h-11 xl:w-[121.375px] xl:rounded-[24px] xl:px-0"
                        >
                          <span
                            className="flex items-center justify-center whitespace-nowrap text-center text-[14px] font-semibold xl:h-[21px] xl:w-[82px]"
                            style={{
                              fontFamily: 'var(--font-poppins), sans-serif',
                              lineHeight: '21px',
                            }}
                          >
                            {product.available_stock !== null &&
                            Number(product.available_stock) <= 0
                              ? 'Out of stock'
                              : 'Add to Cart'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <Pagination page={safePage} pageCount={pageCount} onChange={setPage} />
        </section>
      </div>
    </div>
  );
}
