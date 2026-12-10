'use client';

import ProductCard from '@/components/product/ProductCard';

/**
 * The "Similar Products" row: the shared card in a sideways scroller, with
 * Add to Cart as before. Cards are a fixed width so two and a bit show on a
 * phone, which says "scroll me" without an arrow.
 */
export default function SimilarProducts({ products }) {
  if (products.length === 0) return null;

  return (
    <ul className="hide-scrollbar -mx-6 flex snap-x snap-mandatory gap-3 overflow-x-auto px-6 pb-5 sm:mx-0 sm:gap-6 sm:px-0">
      {products.map((p) => (
        <li key={p.id} className="w-[160px] flex-shrink-0 snap-start sm:w-[220px] xl:w-[290px]">
          <ProductCard
            product={p}
            sizes="(min-width: 1280px) 290px, (min-width: 640px) 220px, 160px"
            showAddToCart
          />
        </li>
      ))}
    </ul>
  );
}
