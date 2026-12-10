'use client';

import { useState } from 'react';
import Link from 'next/link';
import ProductCard from '@/components/product/ProductCard';
import {
  useProductFacets,
  ProductFilterSidebar,
  SortSelect,
  sortProducts,
} from '@/components/shop/ProductFilters';

const SearchIcon = () => (
  <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
    />
  </svg>
);

const ArrowRightIcon = () => (
  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
  </svg>
);

/**
 * The interactive half of /search: facets, sort and add-to-cart, over the
 * results the server already fetched for `query`. Split out so
 * `app/search/page.jsx` can be a Server Component — mirrors `ShopBrowser`'s
 * split for `/shop`.
 *
 * `useProductFacets` is called with no category list — /search has no
 * category rail of its own, so that facet simply does not render.
 */
export default function SearchResults({ products, query }) {
  const [sortBy, setSortBy] = useState('featured');
  const { filtered, activeFilters, clearFilters, sidebarProps } = useProductFacets(products);
  const visible = sortProducts(filtered, sortBy);

  if (products.length === 0) {
    return (
      <div className="py-20 text-center">
        <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full border border-gray-100 bg-white text-gray-200 shadow-sm">
          <SearchIcon />
        </div>
        <h2 className="mb-3 text-[22px] font-black text-[#1a1a1a]">
          No results for &quot;{query}&quot;
        </h2>
        <p className="mx-auto mb-8 max-w-sm text-[14px] font-medium text-gray-400">
          We couldn&apos;t find any products matching your search. Try different keywords or browse
          our full collection.
        </p>
        <Link
          href="/shop"
          className="bg-brand-blue shadow-brand-blue/20 inline-flex items-center gap-2 rounded-full px-6 py-3 text-[13px] font-bold text-white shadow-md transition-colors hover:bg-[#1e2461]"
        >
          Browse All Products
          <ArrowRightIcon />
        </Link>
      </div>
    );
  }

  // Side-by-side from `xl:` only, the same breakpoint as the filter panel it
  // shares with /shop (ProductFilters.jsx): below it the panel is the
  // full-width "Filters" drawer and the results go underneath.
  return (
    <div className="flex flex-col xl:flex-row xl:items-start xl:gap-[40px]">
      <ProductFilterSidebar {...sidebarProps} />

      <div className="min-w-0 flex-1">
        <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <p className="text-[12px] font-bold uppercase tracking-widest text-gray-400">
            <span className="text-brand-blue text-[16px] font-black">{visible.length}</span> result
            {visible.length !== 1 ? 's' : ''} for{' '}
            <span className="text-[#1a1a1a]">&quot;{query}&quot;</span>
            {activeFilters > 0 && (
              <span className="normal-case tracking-normal text-gray-400">
                {' '}
                (filtered from {products.length})
              </span>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <SortSelect value={sortBy} onChange={setSortBy} />
            <Link
              href="/shop"
              className="text-brand-blue whitespace-nowrap text-[12px] font-bold uppercase tracking-widest hover:underline"
            >
              View All Products
            </Link>
          </div>
        </div>

        {visible.length === 0 ? (
          <div className="rounded-2xl border border-gray-200 bg-white px-6 py-12 text-center">
            <p className="mb-4 text-[15px] font-semibold text-[#1a1a1a]">
              No results match these filters
            </p>
            <button
              type="button"
              onClick={clearFilters}
              className="text-brand-blue text-[13px] font-bold uppercase tracking-widest hover:underline"
            >
              Clear all filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:gap-6 md:grid-cols-3">
            {visible.map((product, index) => (
              <ProductCard
                key={product.id}
                product={product}
                priority={index < 2}
                sizes="(min-width: 1280px) 290px, (min-width: 768px) 30vw, 46vw"
                showAddToCart
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
