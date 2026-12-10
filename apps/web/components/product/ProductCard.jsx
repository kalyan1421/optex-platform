import Image from 'next/image';
import Link from 'next/link';
import { getProductImageUrl } from '@/lib/product-image';
import WishlistToggle from '@/components/wishlist/WishlistToggle';
import CompareToggle from '@/components/compare/CompareToggle';
import StarRating from '@/components/ui/StarRating';
import Price from '@/components/ui/Price';
import AddToCartButton from '@/components/product/AddToCartButton';
import { splitProductName } from '@/components/product/product-name';

const DEFAULT_SIZES = '(min-width: 1280px) 290px, (min-width: 768px) 30vw, 46vw';

/**
 * The one product card (phone audit R2): Shop, category pages, search, Home
 * and similar products each had their own, five designs in all. Image, brand,
 * a two-line name, colour, rating, price and the wishlist heart; compare and
 * Add to Cart where a page offers them. No badges: the old Home row labelled
 * products "Best seller" or "Hot" by their position in the list.
 *
 * Fluid width, so the grid decides the size: two columns on phones.
 */
export default function ProductCard({
  product,
  priority = false,
  sizes = DEFAULT_SIZES,
  showCompare = false,
  showAddToCart = false,
}) {
  const href = `/product/${product.slug}`;
  const { title, variant } = splitProductName(product);

  return (
    <article className="border-line group relative flex h-full min-w-0 flex-col overflow-hidden rounded-[20px] border bg-white transition-shadow duration-300 hover:shadow-lg sm:rounded-[24px]">
      <div className="relative aspect-square w-full shrink-0 bg-[#F5F5F7]">
        {/* The title link below is the card's one link for keyboards and
            screen readers; this one only makes the photo clickable. */}
        <Link href={href} tabIndex={-1} aria-hidden="true" className="absolute inset-0">
          <Image
            src={getProductImageUrl(product, undefined, '400')}
            alt=""
            fill
            sizes={sizes}
            priority={priority}
            className="object-contain p-2 transition-transform duration-500 group-hover:scale-105"
          />
        </Link>
        {showCompare && (
          <CompareToggle
            product={product}
            image={getProductImageUrl(product)}
            className="absolute left-2 top-2 z-10 bg-white/90"
          />
        )}
        <WishlistToggle
          productId={product.id}
          productName={product.name}
          className="absolute right-2 top-2 z-10"
        />
      </div>

      <div className="flex flex-1 flex-col p-3 sm:p-4">
        {product.brand && (
          <p className="text-ink-muted truncate text-[12px] font-semibold uppercase tracking-[0.08em]">
            {product.brand}
          </p>
        )}
        <h3
          className="text-brand-dark mt-1 text-[14px] font-semibold leading-[20px] sm:text-[16px] sm:leading-[22px]"
          style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
        >
          <Link
            href={href}
            aria-label={product.name}
            // The clamp sits on the link, not the heading, so the link's box
            // ends where its second line does; -my/py make it 44 px tall
            // without moving anything.
            className="hover:text-brand-blue -my-0.5 line-clamp-2 py-0.5 transition-colors"
          >
            {title}
          </Link>
        </h3>
        {variant && (
          <p className="text-ink-muted mt-0.5 truncate text-[12px] sm:text-[13px]">{variant}</p>
        )}
        <StarRating rating={product.rating_avg} count={product.rating_count} className="mt-1.5" />
        <div className="mt-auto pt-2">
          <Price amount={product.price_kes} />
        </div>
        {showAddToCart && <AddToCartButton product={product} className="mt-3" />}
      </div>
    </article>
  );
}
