import { BadRequestException } from '@nestjs/common';

/** Stable `code` when a promo code is sent while promotions are switched off. */
export const PROMO_CODES_DISABLED = 'PROMO_CODES_DISABLED';

/**
 * Whether customers may apply promo codes (`PROMO_CODES_ENABLED`).
 *
 * OFF unless set to exactly `true`: the owner launches with no promotions, so
 * a missing or garbled value must never switch discounts on. Admin promotion
 * management is unaffected — staff can still prepare codes ahead of time.
 */
export function promoCodesEnabled(
  raw: string | undefined = process.env.PROMO_CODES_ENABLED,
): boolean {
  return raw?.trim().toLowerCase() === 'true';
}

/** 400 `{ code: 'PROMO_CODES_DISABLED' }` unless promo codes are switched on. */
export function assertPromoCodesEnabled(
  raw: string | undefined = process.env.PROMO_CODES_ENABLED,
): void {
  if (!promoCodesEnabled(raw)) {
    throw new BadRequestException({
      code: PROMO_CODES_DISABLED,
      message: 'Promo codes are not available right now.',
    });
  }
}
