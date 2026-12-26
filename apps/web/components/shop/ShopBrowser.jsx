'use client';

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import ProductCard from '@/components/product/ProductCard';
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

/** The address as it is now, written the way `useSearchParams` writes it. */
const addressQuery = () => new URLSearchParams(window.location.search).toString();

const keyOf = (selection) => FACET_KEYS.map((k) => selection[k] || 'All').join('|');

/**
 * Tells the grid what the address says, at first and whenever a link changes it:
 * "Shop" in the header, pressed on a filtered shop, must clear the filters.
 * On its own because `useSearchParams` takes everything inside its Suspense
 * boundary out of the server-rendered page, and the grid has to stay in it.
 */
function WatchQuery({ onQuery }) {
  const query = useSearchParams().toString();
  useEffect(() => {
    onQuery(query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);
  return null;
}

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
  // A page number belongs to the filters it was chosen under: page 4 of the
  // whole catalogue is usually past the end of a filtered one.
  const [paging, setPaging] = useState({ page: 1, key: keyOf({}) });
  const topRef = useRef(null);

  const { filtered, activeFilters, clearFilters, selection, applySelection, sidebarProps } =
    useProductFacets(products, categories);

  const selectionKey = keyOf(selection);
  const page = paging.key === selectionKey ? paging.page : 1;

  function goToPage(n) {
    setPaging({ page: n, key: selectionKey });
    topRef.current?.scrollIntoView({ block: 'start' });
  }

  // ── URL sync ──────────────────────────────────────────────────────────────
  // Filters, sort and page live in the query string so a filtered view can be
  // shared, bookmarked, and survives Back from a product page.
  const [urlReady, setUrlReady] = useState(false);
  const ownQuery = useRef(null);
  function readQuery(query) {
    // Written by the effect below, or already out of date.
    if (query === ownQuery.current || query !== addressQuery()) return;
    ownQuery.current = query;
    const sp = new URLSearchParams(query);
    const fromUrl = Object.fromEntries(FACET_KEYS.map((key) => [key, sp.get(key)]));
    applySelection(fromUrl);
    const sort = sp.get('sort');
    setSortBy(SORT_VALUES.includes(sort) ? sort : 'featured');
    const urlPage = Number.parseInt(sp.get('page') ?? '', 10);
    setPaging({ page: urlPage > 1 ? urlPage : 1, key: keyOf(fromUrl) });
    setUrlReady(true);
  }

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
    const query = sp.toString();
    if (query === addressQuery()) return;
    ownQuery.current = query;
    // `null`, not the current state: that one tells Next to ignore the change,
    // and a link back to the plain page would then not count as one.
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
    // `selection` is represented by `selectionKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionKey, sortBy, page, urlReady]);

  const visible = sortProducts(filtered, sortBy);

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  // Clamp rather than trust `page`: an old link can ask for one past the end.
  const safePage = Math.min(page, pageCount);
  const pageItems = visible.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="mx-auto mb-12 w-full max-w-[1240px] px-6 xl:mb-[100px] xl:mt-[40px] xl:px-[16px]">
      <Suspense fallback={null}>
        <WatchQuery onQuery={readQuery} />
      </Suspense>
      <div className="flex flex-col xl:flex-row xl:items-start xl:gap-[40px]">
        <ProductFilterSidebar {...sidebarProps} />

        {/* Product Grid Area (Width: 918px) */}
        <section className="mt-10 flex flex-col xl:mt-0 xl:w-[918px] xl:gap-[24px]">
          {/* Top Header */}
          {/* Wraps on a phone: the count and the sort menu do not fit on one
              375px row, and the menu used to run off the right edge. */}
          <div
            ref={topRef}
            className="flex scroll-mt-28 flex-wrap items-center justify-between gap-3 xl:h-[36px] xl:w-[918px]"
          >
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
                {products.length === 0
                  ? 'No frames to show at the moment'
                  : 'No frames match these filters'}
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

          <div className="grid grid-cols-2 gap-3 sm:gap-6 xl:w-[918px] xl:grid-cols-3 xl:gap-[24px]">
            {pageItems.map((product, index) => (
              <ProductCard
                key={product.id}
                product={product}
                // The first row is the likely LCP; Next lazy-loads <Image> otherwise.
                priority={index < 4}
                sizes="(min-width: 1280px) 290px, 46vw"
                showCompare
                showAddToCart
              />
            ))}
          </div>

          <Pagination page={safePage} pageCount={pageCount} onChange={goToPage} />
        </section>
      </div>
    </div>
  );
}
