import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AddCartItemDto } from '../../src/modules/cart/dto/add-cart-item.dto';
import {
  CreateLensOptionDto,
  UpdateDeliverySettingsDto,
} from '../../src/modules/lenses/dto/lens-option.dto';
import {
  LENS_ERROR,
  PICKUP_UNAVAILABLE,
  computeDeliveryFee,
  describeStoredSelection,
  priceLensSelection,
  quoteDelivery,
  snapshotToView,
  type DeliverySettingsRow,
  type LensOptionRow,
} from '../../src/modules/lenses/lens-pricing';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const opt = (
  n: number,
  code: string,
  kind: 'vision' | 'coating',
  price: number,
  extra: Partial<LensOptionRow> = {},
): LensOptionRow => ({
  id: id(n),
  code,
  kind,
  name: code.replace(/_/g, ' '),
  description: null,
  price_kes: price,
  requires_prescription: false,
  sort: n,
  active: true,
  ...extra,
});

const OPTIONS: LensOptionRow[] = [
  opt(1, 'frame_only', 'vision', 0),
  opt(2, 'single_vision', 'vision', 2500, { requires_prescription: true }),
  opt(3, 'progressive', 'vision', 8500, { requires_prescription: true }),
  opt(4, 'non_rx_tint', 'vision', 500),
  opt(10, 'anti_glare', 'coating', 1000),
  opt(11, 'blue_light', 'coating', 1500),
  opt(12, 'photochromic', 'coating', 3000, { active: false }),
];

const SETTINGS: DeliverySettingsRow = {
  flat_fee_kes: 300,
  free_over_kes: 5000,
  nairobi_same_day: true,
  pickup_in_store: true,
};

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(BadRequestException);
    return ((e as BadRequestException).getResponse() as { code?: string }).code;
  }
  return undefined;
}

describe('priceLensSelection', () => {
  it('prices vision + coatings and stores ids only', () => {
    const { stored, view } = priceLensSelection(
      { visionId: id(2), coatingIds: [id(11), id(10), id(10)], prescriptionLater: true },
      OPTIONS,
    );
    expect(view.lensPriceKes).toBe(2500 + 1000 + 1500);
    // de-duplicated and in sort order
    expect(stored).toEqual({
      visionId: id(2),
      coatingIds: [id(10), id(11)],
      prescriptionId: null,
      prescriptionLater: true,
    });
    expect(JSON.stringify(stored)).not.toMatch(/price/i);
  });

  it('frame only costs nothing and needs no prescription', () => {
    const { view } = priceLensSelection({ visionId: id(1) }, OPTIONS);
    expect(view.lensPriceKes).toBe(0);
    expect(view.requiresPrescription).toBe(false);
  });

  it('refuses coatings on frame only', () => {
    expect(
      codeOf(() => priceLensSelection({ visionId: id(1), coatingIds: [id(10)] }, OPTIONS)),
    ).toBe(LENS_ERROR.COATINGS_NEED_LENS);
  });

  it('refuses unknown, inactive or wrong-kind options', () => {
    expect(codeOf(() => priceLensSelection({ visionId: id(99) }, OPTIONS))).toBe(
      LENS_ERROR.OPTION_UNAVAILABLE,
    );
    expect(codeOf(() => priceLensSelection({ visionId: id(10) }, OPTIONS))).toBe(
      LENS_ERROR.OPTION_UNAVAILABLE,
    );
    expect(
      codeOf(() => priceLensSelection({ visionId: id(4), coatingIds: [id(12)] }, OPTIONS)),
    ).toBe(LENS_ERROR.OPTION_UNAVAILABLE);
    expect(
      codeOf(() => priceLensSelection({ visionId: id(4), coatingIds: [id(2)] }, OPTIONS)),
    ).toBe(LENS_ERROR.OPTION_UNAVAILABLE);
  });

  it('requires a prescription or "send later" for prescription lenses', () => {
    expect(codeOf(() => priceLensSelection({ visionId: id(3) }, OPTIONS))).toBe(
      LENS_ERROR.PRESCRIPTION_REQUIRED,
    );
    const later = priceLensSelection({ visionId: id(3), prescriptionLater: true }, OPTIONS);
    expect(later.stored.prescriptionLater).toBe(true);
    const rx = priceLensSelection(
      { visionId: id(3), prescriptionId: id(500) },
      OPTIONS,
      () => true,
    );
    expect(rx.stored).toMatchObject({ prescriptionId: id(500), prescriptionLater: false });
  });

  it("refuses someone else's prescription", () => {
    expect(
      codeOf(() =>
        priceLensSelection({ visionId: id(2), prescriptionId: id(500) }, OPTIONS, () => false),
      ),
    ).toBe(LENS_ERROR.PRESCRIPTION_NOT_FOUND);
  });

  it('drops a prescription on lenses that do not need one', () => {
    const { stored } = priceLensSelection(
      { visionId: id(4), prescriptionId: id(500), prescriptionLater: true },
      OPTIONS,
      () => false,
    );
    expect(stored).toMatchObject({ prescriptionId: null, prescriptionLater: false });
  });
});

describe('describeStoredSelection', () => {
  it('re-prices with current prices', () => {
    const priceUp = OPTIONS.map((o) => (o.id === id(2) ? { ...o, price_kes: 3000 } : o));
    const v = describeStoredSelection(
      { visionId: id(2), coatingIds: [id(10)], prescriptionId: null, prescriptionLater: true },
      priceUp,
    );
    expect(v?.lensPriceKes).toBe(4000);
    expect(v?.unavailable).toBe(false);
  });

  it('flags a deactivated option instead of throwing', () => {
    const v = describeStoredSelection({ visionId: id(4), coatingIds: [id(12)] }, OPTIONS);
    expect(v?.unavailable).toBe(true);
    expect(v?.lensPriceKes).toBe(0);
  });

  it('returns null for no lens', () => {
    expect(describeStoredSelection(undefined, OPTIONS)).toBeNull();
    expect(describeStoredSelection({ frameColor: 'black' }, OPTIONS)).toBeNull();
  });
});

describe('delivery fee', () => {
  it('charges the flat fee below the threshold', () => {
    expect(computeDeliveryFee(SETTINGS, 4999.99, 'delivery')).toBe(300);
  });

  it('is free at and above the threshold', () => {
    expect(computeDeliveryFee(SETTINGS, 5000, 'delivery')).toBe(0);
    expect(computeDeliveryFee(SETTINGS, 12000, 'delivery')).toBe(0);
  });

  it('never goes free without a threshold', () => {
    expect(computeDeliveryFee({ ...SETTINGS, free_over_kes: null }, 1e6, 'delivery')).toBe(300);
  });

  it('pickup is free, and refused when switched off', () => {
    expect(computeDeliveryFee(SETTINGS, 100, 'pickup')).toBe(0);
    expect(
      codeOf(() => computeDeliveryFee({ ...SETTINGS, pickup_in_store: false }, 100, 'pickup')),
    ).toBe(PICKUP_UNAVAILABLE);
  });

  it('quotes progress towards free delivery', () => {
    expect(quoteDelivery(SETTINGS, 3500)).toEqual({
      deliveryFeeKes: 300,
      flatFeeKes: 300,
      freeOverKes: 5000,
      freeDelivery: false,
      remainingForFreeKes: 1500,
      pickupInStore: true,
      nairobiSameDay: true,
    });
    expect(quoteDelivery(SETTINGS, 6000)).toMatchObject({
      deliveryFeeKes: 0,
      freeDelivery: true,
      remainingForFreeKes: 0,
    });
    expect(
      quoteDelivery({ ...SETTINGS, free_over_kes: null }, 6000).remainingForFreeKes,
    ).toBeNull();
  });

  it('a frame + lenses line counts lenses towards the threshold', () => {
    // KES 3,500 frame + single vision 2,500 = 6,000 → free delivery
    const lens = priceLensSelection({ visionId: id(2), prescriptionLater: true }, OPTIONS).view;
    expect(computeDeliveryFee(SETTINGS, 3500 + lens.lensPriceKes, 'delivery')).toBe(0);
  });
});

describe('snapshotToView', () => {
  it('maps the order_items.lens_selection snapshot', () => {
    expect(
      snapshotToView({
        vision: { id: id(2), code: 'single_vision', name: 'Single vision', price_kes: 2500 },
        coatings: [{ id: id(10), code: 'anti_glare', name: 'Anti-glare', price_kes: 1000 }],
        requires_prescription: true,
        prescription_id: null,
        prescription_later: true,
        lens_price_kes: 3500,
      }),
    ).toEqual({
      vision: { id: id(2), code: 'single_vision', name: 'Single vision', priceKes: 2500 },
      coatings: [{ id: id(10), code: 'anti_glare', name: 'Anti-glare', priceKes: 1000 }],
      requiresPrescription: true,
      prescriptionId: null,
      prescriptionLater: true,
      lensPriceKes: 3500,
    });
    expect(snapshotToView(null)).toBeNull();
  });
});

describe('DTO validation', () => {
  const errorsFor = async <T extends object>(cls: new () => T, body: object) =>
    (
      await validate(plainToInstance(cls, body), { whitelist: true, forbidNonWhitelisted: true })
    ).map((e) => [e.property, ...(e.children ?? []).map((c) => c.property)].join('.'));

  it('accepts a lens selection on add-to-cart', async () => {
    expect(
      await errorsFor(AddCartItemDto, {
        productId: id(1),
        lens: { visionId: id(2), coatingIds: [id(10)], prescriptionLater: true },
      }),
    ).toEqual([]);
  });

  it('rejects a malformed lens selection and any client price', async () => {
    expect(await errorsFor(AddCartItemDto, { productId: id(1), lens: { visionId: 'x' } })).toEqual([
      'lens.visionId',
    ]);
    expect(
      await errorsFor(AddCartItemDto, {
        productId: id(1),
        lens: { visionId: id(2), coatingIds: ['nope'] },
      }),
    ).toEqual(['lens.coatingIds']);
    expect(
      await errorsFor(AddCartItemDto, {
        productId: id(1),
        lens: { visionId: id(2), priceKes: 1 },
      }),
    ).toEqual(['lens.priceKes']);
  });

  it('validates lens options and delivery settings', async () => {
    expect(
      await errorsFor(CreateLensOptionDto, {
        code: 'polarised',
        kind: 'coating',
        name: 'Polarised',
        priceKes: 2000,
      }),
    ).toEqual([]);
    expect(
      await errorsFor(CreateLensOptionDto, {
        code: 'Bad Code',
        kind: 'frame',
        name: 'x',
        priceKes: -1,
      }),
    ).toEqual(['code', 'kind', 'priceKes']);
    expect(
      await errorsFor(UpdateDeliverySettingsDto, {
        flatFeeKes: 300,
        freeOverKes: null,
        nairobiSameDay: false,
        pickupInStore: true,
      }),
    ).toEqual([]);
    expect(
      await errorsFor(UpdateDeliverySettingsDto, {
        flatFeeKes: 2.5,
        freeOverKes: -5,
        nairobiSameDay: 'yes',
        pickupInStore: true,
      }),
    ).toEqual(['flatFeeKes', 'freeOverKes', 'nairobiSameDay']);
  });
});
