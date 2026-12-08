import {
  cleanCounties,
  countyKey,
  cutoffHhMm,
  isSameDayOpen,
  nairobiMinutes,
  overlappingCounties,
  toOptionsView,
  type DeliveryZoneRow,
  type PickupStationRow,
} from '../../src/modules/delivery/delivery-rules';

/** SPEC-12 F: pure delivery-zone helpers (the fee itself is SQL, see the e2e spec). */
describe('delivery rules', () => {
  const zone = (over: Partial<DeliveryZoneRow> = {}): DeliveryZoneRow => ({
    id: 'z1',
    name: 'Nairobi Metro',
    counties: ['Nairobi'],
    fee_kes: 250,
    free_from_kes: null,
    same_day_available: false,
    same_day_fee_kes: null,
    same_day_cutoff: null,
    active: true,
    ...over,
  });

  describe('countyKey (mirrors SQL delivery_county_key)', () => {
    it.each([
      ['Nairobi', 'nairobi'],
      ['  NAIROBI  ', 'nairobi'],
      ['Nairobi County', 'nairobi'],
      ['Tharaka   Nithi county', 'tharaka nithi'],
      ['Elgeyo-Marakwet', 'elgeyo-marakwet'],
    ])('%s → %s', (input, key) => expect(countyKey(input)).toBe(key));

    it('is null for empty input', () => {
      expect(countyKey('')).toBeNull();
      expect(countyKey('   ')).toBeNull();
      expect(countyKey(null)).toBeNull();
      expect(countyKey(undefined)).toBeNull();
    });
  });

  it('cutoffHhMm trims seconds and rejects junk', () => {
    expect(cutoffHhMm('14:00:00')).toBe('14:00');
    expect(cutoffHhMm('9:30')).toBe('09:30');
    expect(cutoffHhMm(null)).toBeNull();
    expect(cutoffHhMm('noon')).toBeNull();
  });

  it('nairobiMinutes is UTC+3 and wraps midnight', () => {
    expect(nairobiMinutes(new Date('2026-12-09T10:59:00Z'))).toBe(13 * 60 + 59);
    expect(nairobiMinutes(new Date('2026-12-09T22:30:00Z'))).toBe(90);
  });

  describe('isSameDayOpen', () => {
    const at = (iso: string) => new Date(iso);
    it('is closed when the zone does not offer same-day', () => {
      expect(isSameDayOpen(zone(), at('2026-12-09T05:00:00Z'))).toBe(false);
    });
    it('is open all day without a cutoff', () => {
      expect(isSameDayOpen(zone({ same_day_available: true }), at('2026-12-09T20:59:00Z'))).toBe(
        true,
      );
    });
    it('is open strictly before the Nairobi cutoff', () => {
      const z = zone({ same_day_available: true, same_day_cutoff: '14:00:00' });
      expect(isSameDayOpen(z, at('2026-12-09T10:59:00Z'))).toBe(true); // 13:59 EAT
      expect(isSameDayOpen(z, at('2026-12-09T11:00:00Z'))).toBe(false); // 14:00 EAT
    });
    it('a 00:00 cutoff is always closed', () => {
      const z = zone({ same_day_available: true, same_day_cutoff: '00:00' });
      expect(isSameDayOpen(z, at('2026-12-09T21:00:00Z'))).toBe(false);
    });
  });

  it('cleanCounties trims, single-spaces and drops blanks and duplicates', () => {
    expect(cleanCounties([' Nairobi ', 'nairobi county', '', 'Kiambu', 'Tharaka  Nithi'])).toEqual([
      'Nairobi',
      'Kiambu',
      'Tharaka Nithi',
    ]);
  });

  describe('overlappingCounties', () => {
    const zones = [zone(), zone({ id: 'z2', name: 'Old', counties: ['Kiambu'], active: false })];
    it('reports a county another active zone lists', () => {
      expect(
        overlappingCounties({ counties: ['Nairobi County', 'Machakos'], active: true }, zones),
      ).toEqual([{ county: 'Nairobi County', zone: 'Nairobi Metro' }]);
    });
    it('ignores inactive zones, the zone itself, and an inactive candidate', () => {
      expect(overlappingCounties({ counties: ['Kiambu'], active: true }, zones)).toEqual([]);
      expect(overlappingCounties({ id: 'z1', counties: ['Nairobi'], active: true }, zones)).toEqual(
        [],
      );
      expect(overlappingCounties({ counties: ['Nairobi'], active: false }, zones)).toEqual([]);
    });
  });

  describe('toOptionsView', () => {
    const settings = { flat_fee_kes: 300, free_over_kes: 5000, pickup_in_store: true };
    const station = (over: Partial<PickupStationRow> = {}): PickupStationRow => ({
      id: 's1',
      zone_id: 'z1',
      name: 'Westlands',
      address: 'Sarit Centre',
      provider: 'Wells Fargo',
      lat: null,
      lng: null,
      active: true,
      ...over,
    });

    it('with no zones it is just the flat fee (the hard rule)', () => {
      expect(toOptionsView(settings, [], [], new Date())).toEqual({
        flatFeeKes: 300,
        freeOverKes: 5000,
        pickupInStore: true,
        zones: [],
        stations: [],
      });
    });

    it('drops inactive zones and stations, and stations of inactive zones', () => {
      const view = toOptionsView(
        settings,
        [
          zone({ id: 'z2', name: 'B zone' }),
          zone({ name: 'A zone' }),
          zone({ id: 'z3', name: 'Off', active: false }),
        ],
        [
          station(),
          station({ id: 's2', active: false }),
          station({ id: 's3', zone_id: 'z3' }),
          station({ id: 's4', zone_id: 'z2', name: 'Athi River', lat: -1.4, lng: 36.9 }),
        ],
        new Date('2026-12-09T08:00:00Z'),
      );
      expect(view.zones.map((z) => z.name)).toEqual(['A zone', 'B zone']);
      expect(view.stations).toEqual([
        expect.objectContaining({ id: 's4', zoneName: 'B zone', lat: -1.4, lng: 36.9 }),
        expect.objectContaining({ id: 's1', zoneName: 'A zone', provider: 'Wells Fargo' }),
      ]);
    });

    it('reports the cutoff as HH:MM and whether same-day is open now', () => {
      const view = toOptionsView(
        settings,
        [
          zone({
            same_day_available: true,
            same_day_fee_kes: 400,
            same_day_cutoff: '14:00:00',
            free_from_kes: 8000,
          }),
        ],
        [],
        new Date('2026-12-09T08:00:00Z'),
      );
      expect(view.zones[0]).toEqual({
        id: 'z1',
        name: 'Nairobi Metro',
        counties: ['Nairobi'],
        feeKes: 250,
        freeFromKes: 8000,
        sameDayAvailable: true,
        sameDayFeeKes: 400,
        sameDayCutoff: '14:00',
        sameDayOpenNow: true,
      });
    });
  });
});
