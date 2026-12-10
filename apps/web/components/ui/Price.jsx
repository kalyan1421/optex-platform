import { kes } from '@/lib/money';

/**
 * The one way a price is drawn in a listing: "KES 3,500", currency and number
 * the same size, brand navy, never wrapping. There used to be five styles,
 * one with an 8 px "KES" (phone audit R7).
 */
const SIZES = {
  sm: 'text-[14px] leading-[20px]',
  md: 'text-[16px] leading-[24px] sm:text-[18px] sm:leading-[26px]',
  lg: 'text-[22px] leading-[30px]',
};

export default function Price({ amount, size = 'md', precise = false, className = '' }) {
  return (
    <span
      className={`text-brand-blue whitespace-nowrap font-bold tabular-nums ${SIZES[size] ?? SIZES.md} ${className}`}
      style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
    >
      {kes(amount, { precise })}
    </span>
  );
}
