import '../../../core/models/money.dart';
import 'delivery_options.dart';
import 'lens_summary.dart';

/// What the bag can honestly promise about getting the order to the customer.
///
/// Built only from the server's data: the cart's delivery quote (fee, free
/// threshold, distance to it) and the delivery options (zones, their free
/// thresholds, and same-day only while `sameDayOpenNow` says the cutoff has
/// not passed). No dates and no "arrives by" — the API does not promise one.
class DeliveryPromise {
  const DeliveryPromise({
    required this.headline,
    this.progressMessage,
    this.progress,
    this.notes = const <String>[],
  });

  /// "Free delivery on this order" / "Delivery KSh 300 · free from KSh 5,000".
  final String headline;

  /// The server's "Add KSh 1,500 more for free delivery", when it sent one.
  final String? progressMessage;

  /// 0..1 towards free delivery, shown with [progressMessage].
  final double? progress;

  /// Same-day and collection lines.
  final List<String> notes;
}

/// The promise for a bag at [subtotalKes].
///
/// When zones exist and the customer's [county] falls in one, that zone's fee
/// is quoted; otherwise the cart's own server quote, which is the flat rule.
DeliveryPromise deliveryPromise({
  required DeliveryQuote? quote,
  required DeliveryOptions options,
  required num subtotalKes,
  String? county,
}) {
  final DeliveryZone? zone = options.zoneForCounty(county);
  // Zones price by county. Without one to go on, no single fee is true for
  // everyone, so the card says so instead of quoting the flat fee.
  final bool unpriced =
      zone == null && options.hasZones && (county ?? '').trim().isEmpty;

  num? fee;
  num? freeFrom;
  String? progressMessage;
  double? progress;
  if (zone != null) {
    fee = zone.baseFee(subtotalKes);
    freeFrom = zone.freeFromKes;
  } else if (unpriced) {
    fee = null;
  } else if (quote != null) {
    fee = quote.deliveryFeeKes;
    freeFrom = quote.freeOverKes;
    if (quote.deliveryFeeKes > 0) {
      progressMessage = quote.progressMessage;
      progress = progressMessage == null ? null : quote.progress;
    }
  } else {
    fee = options.flatFee(subtotalKes);
    freeFrom = options.freeOverKes;
  }

  final String headline = fee == null
      ? 'Delivery is priced by area'
      : fee <= 0
      ? 'Free delivery on this order'
      : freeFrom != null
      ? 'Delivery ${formatKes(fee)} · free from ${formatKes(freeFrom)}'
      : 'Delivery ${formatKes(fee)}';

  final List<DeliveryZone> sameDayZones = <DeliveryZone>[
    for (final DeliveryZone z in options.zones)
      // The customer's own zone; or, with no address yet, any zone open now.
      if (z.sameDayOffered && (zone != null ? z.id == zone.id : unpriced)) z,
  ];

  final bool pickupInStore = quote?.pickupInStore ?? options.pickupInStore;

  return DeliveryPromise(
    headline: headline,
    progressMessage: progressMessage,
    progress: progress,
    notes: <String>[
      for (final DeliveryZone z in sameDayZones.take(2))
        z.sameDayCutoff == null
            ? 'Same-day delivery in ${z.name} is open today.'
            : 'Same-day delivery in ${z.name} if you order before '
                  '${z.sameDayCutoff}.',
      if (unpriced) 'You will see the fee for your address at checkout.',
      if (pickupInStore) 'Or collect it free from any Optex branch.',
    ],
  );
}
