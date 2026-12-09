import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ShippingAddressDto } from './shipping-address.dto';

/**
 * Payment methods accepted at checkout.
 *
 * The Postgres `payment_method` enum is still `mpesa | pesapal | cod` and
 * historical COD orders remain readable — the admin COD ledger depends on that.
 * Cash on delivery was withdrawn (CLIENT-ANSWERS E6) and re-enabled by the
 * owner on 2026-12-07 (sprint contract C8). It is accepted here; whether it is
 * currently OFFERED is `COD_ENABLED` (default on), checked in
 * `OrdersService.checkout`, which also applies the optional `COD_MAX_KES`.
 */
export enum CheckoutPaymentMethod {
  /** C8: re-enabled by the owner (2026-12-07); gated by `COD_ENABLED` in the service. */
  COD = 'cod',
  MPESA = 'mpesa',
  PESAPAL = 'pesapal',
}

/**
 * Delivery options. `delivery` adds a shipping fee (the address county picks
 * the zone, SPEC-12 F); `pickup` (collect from a branch) is free; `station`
 * (collect from a courier pickup station) pays the station's zone fee.
 * Defaults to `delivery` when omitted.
 */
export enum CheckoutDeliveryOption {
  DELIVERY = 'delivery',
  PICKUP = 'pickup',
  STATION = 'station',
}

/**
 * Body for `POST /checkout`.
 *
 * SECURITY (S-1 fix): this DTO deliberately accepts NO monetary fields, no
 * `status`, and no `payment_status`. Every amount and state is recomputed
 * server-side from `products` + `promo_codes`; nothing about price or payment
 * standing is ever trusted from the client. `whitelist: true` on the global
 * ValidationPipe strips any extra properties (e.g. an injected `total_kes`).
 */
export class CheckoutDto {
  @ApiProperty({
    enum: CheckoutPaymentMethod,
    description: 'How the order will be paid for',
    example: CheckoutPaymentMethod.MPESA,
  })
  @IsEnum(CheckoutPaymentMethod)
  paymentMethod!: CheckoutPaymentMethod;

  @ApiProperty({ type: ShippingAddressDto, description: 'Delivery address' })
  @ValidateNested()
  @Type(() => ShippingAddressDto)
  shippingAddress!: ShippingAddressDto;

  @ApiPropertyOptional({
    enum: CheckoutDeliveryOption,
    description: 'Delivery vs. branch pickup (defaults to delivery)',
    default: CheckoutDeliveryOption.DELIVERY,
  })
  @IsEnum(CheckoutDeliveryOption)
  @IsOptional()
  deliveryOption?: CheckoutDeliveryOption;

  @ApiPropertyOptional({
    description: "SPEC-12 F: the pickup station (required when deliveryOption is 'station')",
    format: 'uuid',
  })
  @ValidateIf((o: CheckoutDto) => o.deliveryOption === CheckoutDeliveryOption.STATION)
  @IsUUID()
  pickupStationId?: string;

  @ApiPropertyOptional({
    description:
      "The branch the customer collects from (for deliveryOption 'pickup'). Must be an active " +
      'branch. Stored on the order beside the free-text collection address. Clients should ' +
      'always send it; an older client that omits it is still accepted.',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  pickupBranchId?: string;

  @ApiPropertyOptional({
    description:
      'SPEC-12 F: same-day home delivery (only when the zone offers it and before its Nairobi-time cutoff)',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  sameDay?: boolean;

  @ApiPropertyOptional({
    description: 'Promo code to apply (validated and re-priced server-side)',
    example: 'WELCOME10',
  })
  @IsString()
  @IsOptional()
  @MaxLength(64)
  promoCode?: string;
}
