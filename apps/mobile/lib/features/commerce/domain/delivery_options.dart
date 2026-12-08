/// Delivery zones and pickup stations (`GET /delivery/options`, SPEC-12 F).
///
/// The server is the authority on what an order costs: `place_order` prices
/// delivery with SQL `delivery_quote()`. The rules below mirror it **for
/// display only**, so checkout can show the fee before the order exists.
/// With no active zones every figure here equals today's flat fee, and
/// checkout looks exactly as it did before zones existed.
library;

import 'checkout_draft.dart';

/// A county as the zone matcher compares it: lowercase, trimmed, single
/// spaces, and a trailing " county" dropped ("Nairobi County" == "nairobi").
String normaliseCounty(String? raw) {
  String s = (raw ?? '').trim().toLowerCase().replaceAll(RegExp(r'\s+'), ' ');
  if (s.endsWith(' county')) s = s.substring(0, s.length - ' county'.length);
  return s.trim();
}

num? _num(Object? v) => v is num ? v : null;
String? _str(Object? v) => v is String && v.trim().isNotEmpty ? v.trim() : null;

/// One active delivery zone.
class DeliveryZone {
  const DeliveryZone({
    required this.id,
    required this.name,
    required this.counties,
    required this.feeKes,
    this.freeFromKes,
    this.sameDayAvailable = false,
    this.sameDayFeeKes,
    this.sameDayCutoff,
    this.sameDayOpenNow = false,
  });

  final String id;
  final String name;
  final List<String> counties;
  final num feeKes;

  /// Subtotal from which the base fee is waived; null = never free here.
  final num? freeFromKes;
  final bool sameDayAvailable;
  final num? sameDayFeeKes;

  /// "HH:MM" Nairobi time, or null for no cutoff.
  final String? sameDayCutoff;

  /// The server's verdict on whether it is still before the cutoff.
  final bool sameDayOpenNow;

  /// Same-day can be chosen right now in this zone.
  bool get sameDayOffered => sameDayAvailable && sameDayOpenNow;

  bool covers(String? county) {
    final String c = normaliseCounty(county);
    if (c.isEmpty) return false;
    return counties.any((String z) => normaliseCounty(z) == c);
  }

  /// Base fee at [subtotalKes] (same-day not included).
  num baseFee(num subtotalKes) {
    final num? free = freeFromKes;
    if (free != null && subtotalKes >= free) return 0;
    return feeKes;
  }

  static DeliveryZone? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final String? id = _str(raw['id']);
    if (id == null) return null;
    return DeliveryZone(
      id: id,
      name: _str(raw['name']) ?? 'Zone',
      counties: (raw['counties'] is List ? raw['counties'] as List : const [])
          .whereType<String>()
          .toList(growable: false),
      feeKes: _num(raw['feeKes']) ?? 0,
      freeFromKes: _num(raw['freeFromKes']),
      sameDayAvailable: raw['sameDayAvailable'] == true,
      sameDayFeeKes: _num(raw['sameDayFeeKes']),
      sameDayCutoff: _str(raw['sameDayCutoff']),
      sameDayOpenNow: raw['sameDayOpenNow'] == true,
    );
  }
}

/// One active pickup station (e.g. a Wells Fargo office).
class PickupStation {
  const PickupStation({
    required this.id,
    required this.zoneId,
    required this.name,
    this.zoneName,
    this.address,
    this.provider,
    this.lat,
    this.lng,
  });

  final String id;
  final String zoneId;
  final String? zoneName;
  final String name;
  final String? address;
  final String? provider;
  final num? lat;
  final num? lng;

  String get label {
    final String head = provider == null ? name : '$provider · $name';
    return address == null ? head : '$head — $address';
  }

  static PickupStation? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final String? id = _str(raw['id']);
    final String? zoneId = _str(raw['zoneId']);
    if (id == null || zoneId == null) return null;
    return PickupStation(
      id: id,
      zoneId: zoneId,
      zoneName: _str(raw['zoneName']),
      name: _str(raw['name']) ?? 'Pickup station',
      address: _str(raw['address']),
      provider: _str(raw['provider']),
      lat: _num(raw['lat']),
      lng: _num(raw['lng']),
    );
  }

  /// The shipping payload for a station order: the customer's name and phone
  /// at the station's address (the web checkout sends the same shape).
  ShippingAddress toShipping({required String name, required String phone}) {
    final String where = provider == null
        ? this.name
        : '$provider ${this.name}';
    return ShippingAddress(
      name: name,
      phone: phone,
      address: address == null
          ? 'Collect at $where'
          : 'Collect at $where — $address',
      city: this.name,
      county: zoneName ?? this.name,
    );
  }
}

/// `GET /delivery/options`.
class DeliveryOptions {
  const DeliveryOptions({
    required this.flatFeeKes,
    this.freeOverKes,
    this.pickupInStore = true,
    this.zones = const <DeliveryZone>[],
    this.stations = const <PickupStation>[],
  });

  final num flatFeeKes;
  final num? freeOverKes;
  final bool pickupInStore;
  final List<DeliveryZone> zones;
  final List<PickupStation> stations;

  /// What checkout assumes when the call fails: no zones, so today's
  /// behaviour (the cart's own quote drives the display).
  static const DeliveryOptions none = DeliveryOptions(
    flatFeeKes: 300,
    freeOverKes: 5000,
  );

  bool get hasZones => zones.isNotEmpty;
  bool get hasStations => stations.isNotEmpty;

  factory DeliveryOptions.fromJson(Object? raw) {
    if (raw is! Map) return none;
    return DeliveryOptions(
      flatFeeKes: _num(raw['flatFeeKes']) ?? 300,
      freeOverKes: raw.containsKey('freeOverKes')
          ? _num(raw['freeOverKes'])
          : 5000,
      pickupInStore: raw['pickupInStore'] != false,
      zones: (raw['zones'] is List ? raw['zones'] as List : const [])
          .map(DeliveryZone.fromJson)
          .whereType<DeliveryZone>()
          .toList(growable: false),
      stations: (raw['stations'] is List ? raw['stations'] as List : const [])
          .map(PickupStation.fromJson)
          .whereType<PickupStation>()
          .toList(growable: false),
    );
  }

  /// First zone (server order) covering [county], or null.
  DeliveryZone? zoneForCounty(String? county) {
    for (final DeliveryZone z in zones) {
      if (z.covers(county)) return z;
    }
    return null;
  }

  PickupStation? station(String? id) {
    if (id == null) return null;
    for (final PickupStation s in stations) {
      if (s.id == id) return s;
    }
    return null;
  }

  DeliveryZone? zone(String? id) {
    if (id == null) return null;
    for (final DeliveryZone z in zones) {
      if (z.id == id) return z;
    }
    return null;
  }

  /// Whether same-day can be ticked for a home delivery to [county].
  bool sameDayOfferedFor(String? county) =>
      zoneForCounty(county)?.sameDayOffered ?? false;

  /// The flat rule, exactly as before zones existed.
  num flatFee(num subtotalKes) {
    final num? free = freeOverKes;
    if (free != null && subtotalKes >= free) return 0;
    return flatFeeKes;
  }

  /// Display fee for a choice, or null when it cannot be priced yet (a
  /// station option with no station picked).
  num? feeFor({
    required DeliveryOption option,
    required num subtotalKes,
    String? county,
    String? stationId,
    bool sameDay = false,
  }) {
    switch (option) {
      case DeliveryOption.pickup:
        return 0;
      case DeliveryOption.station:
        final PickupStation? s = station(stationId);
        if (s == null) return null;
        final DeliveryZone? z = zone(s.zoneId);
        return z?.baseFee(subtotalKes);
      case DeliveryOption.delivery:
        final DeliveryZone? z = zoneForCounty(county);
        if (z == null) return flatFee(subtotalKes);
        final num base = z.baseFee(subtotalKes);
        return sameDay && z.sameDayOffered
            ? base + (z.sameDayFeeKes ?? 0)
            : base;
    }
  }
}
