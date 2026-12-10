'use client';

import { useCart } from '@/context/CartContext';
import { getProductImageUrl } from '@/lib/product-image';

/**
 * Card-level Add to Cart. Shows how many of this product are already in the
 * cart, so a second press visibly does something (the header badge alone was
 * easy to miss mid-scroll). Lines are matched the way CartContext matches
 * them (`productId ?? id`), so variants added on the product page count too.
 */
export default function AddToCartButton({ product, className = '' }) {
  const { addToCart, items } = useCart();
  const qtyInCart = items.reduce(
    (sum, i) => ((i.productId ?? i.id) === product.id ? sum + i.quantity : sum),
    0,
  );
  const outOfStock = product.available_stock != null && Number(product.available_stock) <= 0;

  return (
    <div className={`relative ${className}`}>
      {qtyInCart > 0 && (
        <span
          aria-hidden="true"
          className="bg-brand-red absolute -right-1.5 -top-1.5 z-10 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[12px] font-bold text-white shadow-sm"
        >
          {qtyInCart}
        </span>
      )}
      <button
        type="button"
        disabled={outOfStock}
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
        className="bg-brand-blue hover:bg-brand-blue-deep flex h-11 w-full items-center justify-center rounded-full px-4 text-[14px] font-semibold text-white transition-colors active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-[#9CA3AF]"
        style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
      >
        {outOfStock ? 'Out of stock' : 'Add to Cart'}
      </button>
    </div>
  );
}
