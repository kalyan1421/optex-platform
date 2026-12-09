import 'json.dart';

/// What the product page says about getting a frame home, read from the
/// public `GET /delivery/options` (SPEC-12 F).
///
/// Only the settings the page needs, and no defaults of our own: when the
/// endpoint fails the card says so rather than quoting a fee the shop may have
/// changed. The server prices delivery at checkout either way
/// (`delivery_quote()` inside `place_order`), so this is information, not a
/// quote.
class DeliveryInfo {
  const DeliveryInfo({
    required this.flatFeeKes,
    required this.pickupInStore,
    this.freeOverKes,
    this.hasZones = false,
  });

  /// The fee when no zone covers the address. Null when the server sent none.
  final num? flatFeeKes;

  /// Subtotal from which delivery is free; null means never free.
  final num? freeOverKes;

  /// Whether customers may collect from a branch.
  final bool pickupInStore;

  /// True when the shop has set county zones, so one flat fee would be
  /// misleading. The page then says the fee depends on the county.
  final bool hasZones;

  factory DeliveryInfo.fromJson(Map<String, dynamic> json) {
    final Object? zones = json['zones'];
    return DeliveryInfo(
      flatFeeKes: asNumOrNull(json['flatFeeKes']),
      freeOverKes: asNumOrNull(json['freeOverKes']),
      pickupInStore: json['pickupInStore'] != false,
      hasZones: zones is List && zones.isNotEmpty,
    );
  }
}
