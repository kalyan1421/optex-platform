'use client';

import { useState } from 'react';
import Image from 'next/image';
import ProductCard from '@/components/product/ProductCard';

const UI_CATEGORIES = [
  {
    id: 'glasses',
    name: 'Eye Glasses',
    image: '/images/eyeglasses-fc.webp',
    keywords: ['glass', 'eyeglass', 'optic', 'reading'],
  },
  {
    id: 'shades',
    name: 'Shades',
    image: '/images/shades-fc.webp',
    keywords: ['sun', 'shade', 'sunglass'],
  },
  {
    id: 'lens',
    name: 'Contact Lens',
    image: '/images/contactlens-fc.webp',
    keywords: ['contact', 'lens', 'lense'],
  },
];

/**
 * The tab-switching half of Featured Collection: which UI category is
 * active, and the products grid for it. Split out so the section header can
 * stay server-rendered — `products` and `categories` arrive as props,
 * already fetched on the server.
 */
export default function FeaturedCollectionTabs({ products, categories }) {
  function getProductsForTab(tabId) {
    const uiCat = UI_CATEGORIES.find((c) => c.id === tabId);
    if (!uiCat) return [];
    const dbCat = categories.find((c) =>
      uiCat.keywords.some(
        (kw) => c.name.toLowerCase().includes(kw) || (c.slug || '').toLowerCase().includes(kw),
      ),
    );
    // No matching category (the catalogue has no contact lenses yet) shows the
    // empty state: falling back to "any four products" put eyeglass frames
    // under the Contact Lens tab.
    if (!dbCat) return [];
    return products.filter((p) => p.category_id === dbCat.id).slice(0, 4);
  }

  // Only offer tabs that have something to show: a Contact Lens tab that
  // always opens on "nothing here" reads as a broken page. If no tab has
  // products, keep the first so the section still has its empty state.
  const withProducts = UI_CATEGORIES.filter((c) => getProductsForTab(c.id).length > 0);
  const tabs = withProducts.length > 0 ? withProducts : UI_CATEGORIES.slice(0, 1);
  const [activeCategory, setActiveCategory] = useState(tabs[0].id);
  const activeProducts = getProductsForTab(activeCategory);

  return (
    <div className="flex flex-col gap-8 xl:w-[1143px] xl:gap-[40px]">
      {/* Categories Section */}
      <div className="flex w-full flex-row justify-center gap-3 xl:h-[144px] xl:w-[1143px] xl:gap-[16px]">
        {tabs.map((cat) => {
          const isActive = activeCategory === cat.id;

          return (
            <button
              type="button"
              key={cat.id}
              onClick={() => setActiveCategory(cat.id)}
              aria-pressed={isActive}
              className={`relative flex max-w-[370px] flex-1 cursor-pointer flex-col overflow-hidden rounded-[32px] bg-white p-0 text-left transition-all duration-300 xl:h-[144px] ${isActive ? 'border-brand-blue border-2' : 'border border-[#D4D4D4]'} `}
            >
              {/* Inner image area — fills full card */}
              <div className="relative aspect-square w-full overflow-hidden rounded-[28px] xl:aspect-auto xl:w-auto xl:flex-1">
                <Image
                  src={cat.image}
                  alt={cat.name}
                  fill
                  sizes="(min-width: 1280px) 370px, 33vw"
                  className="object-contain transition-transform duration-500 hover:scale-105"
                />
              </div>
              {/* Label below image */}
              <div className="flex items-center justify-center px-1 py-2 xl:shrink-0 xl:py-[6px]">
                <span
                  className="text-center capitalize text-[#000000]"
                  style={{
                    fontFamily: 'var(--font-poppins), sans-serif',
                    fontWeight: 600,
                    fontSize: 'clamp(12px, 3.4vw, 14px)',
                    lineHeight: '1.2',
                  }}
                >
                  {cat.name}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Product Grid */}
      {activeProducts.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-6 xl:w-[1143px] xl:grid-cols-4 xl:gap-[24px]">
          {activeProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              sizes="(min-width: 1280px) 268px, (min-width: 640px) 45vw, 46vw"
            />
          ))}
        </div>
      ) : (
        <div
          className="flex flex-col items-center justify-center bg-[#FFFFFF] xl:h-[377px] xl:w-[1143px]"
          style={{ borderRadius: '32px', border: '1px solid #D4D4D4' }}
        >
          <svg
            width="68"
            height="68"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#717182"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="mb-4"
          >
            <rect x="4" y="11" width="6" height="5" rx="2" />
            <rect x="14" y="11" width="6" height="5" rx="2" />
            <path d="M10 13h4" />
            <path d="M6 11V8a2 2 0 0 1 2-2h1" />
            <path d="M18 11V8a2 2 0 0 0-2-2h-1" />
          </svg>
          <h3
            className="text-[#000000]"
            style={{
              fontFamily: 'var(--font-poppins), sans-serif',
              fontWeight: 600,
              fontSize: '24px',
            }}
          >
            Check back soon for new styles
          </h3>
        </div>
      )}
    </div>
  );
}
