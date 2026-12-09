import '../../../core/models/money.dart';

/// The priced lens choice on a cart or order line (`item.lens`, migration
/// 0058/0059). Cart lines carry current prices; order lines carry the
/// snapshot frozen at checkout. Display only — every money figure the app
/// renders as a total is still the server's.
class LensSummary {
  const LensSummary({
    required this.visionName,
    required this.visionPriceKes,
    required this.coatings,
    required this.lensPriceKes,
    required this.requiresPrescription,
    required this.prescriptionOnFile,
    required this.prescriptionLater,
    this.unavailable = false,
    this.visionId,
    this.coatingIds = const <String>[],
    this.prescriptionId,
  });

  /// Option ids, so "Change lenses" can reopen the picker on this choice.
  final String? visionId;
  final List<String> coatingIds;
  final String? prescriptionId;

  final String visionName;
  final num visionPriceKes;
  final List<({String name, num priceKes})> coatings;
  final num lensPriceKes;
  final bool requiresPrescription;
  final bool prescriptionOnFile;
  final bool prescriptionLater;

  /// An option was switched off after it was added: checkout will refuse it.
  final bool unavailable;

  static LensSummary? fromJson(dynamic raw) {
    if (raw is! Map) return null;
    final dynamic vision = raw['vision'];
    if (vision is! Map) return null;
    return LensSummary(
      visionName: vision['name'] as String? ?? 'Lenses',
      visionPriceKes: vision['priceKes'] as num? ?? 0,
      coatings: <({String name, num priceKes})>[
        for (final dynamic c
            in (raw['coatings'] as List<dynamic>? ?? const <dynamic>[]))
          if (c is Map)
            (
              name: c['name'] as String? ?? '',
              priceKes: c['priceKes'] as num? ?? 0,
            ),
      ],
      lensPriceKes: raw['lensPriceKes'] as num? ?? 0,
      requiresPrescription: raw['requiresPrescription'] as bool? ?? false,
      prescriptionOnFile: raw['prescriptionId'] != null,
      prescriptionLater: raw['prescriptionLater'] as bool? ?? false,
      unavailable: raw['unavailable'] as bool? ?? false,
      visionId: vision['id'] as String?,
      coatingIds: <String>[
        for (final dynamic c
            in (raw['coatings'] as List<dynamic>? ?? const <dynamic>[]))
          if (c is Map && c['id'] is String) c['id'] as String,
      ],
      prescriptionId: raw['prescriptionId'] as String?,
    );
  }

  /// e.g. "Single vision + Anti-glare (+KSh 3,500)".
  String get title {
    final String names = <String>[
      visionName,
      ...coatings.map((({String name, num priceKes}) c) => c.name),
    ].join(' + ');
    return lensPriceKes > 0 ? '$names (+${formatKes(lensPriceKes)})' : names;
  }

  /// The ids-only `lens` body `POST /cart/items` takes, rebuilt from this
  /// summary so a removed line can be put back exactly as it was. Null when
  /// the summary is missing the vision id or an option has been retired —
  /// re-adding then would not restore the same line, so no undo is offered.
  Map<String, dynamic>? get selectionJson {
    final String? vision = visionId;
    if (vision == null || unavailable) return null;
    return <String, dynamic>{
      'visionId': vision,
      'coatingIds': coatingIds,
      if (requiresPrescription && prescriptionId != null)
        'prescriptionId': prescriptionId,
      if (requiresPrescription && prescriptionId == null)
        'prescriptionLater': prescriptionLater,
    };
  }

  /// The power (prescription) chip on a bag line: "Power: on file", "Power:
  /// send later", "Power: needed", or null when these lenses need no power.
  String? get powerStatus {
    if (!requiresPrescription) return null;
    if (prescriptionOnFile) return 'Power: on file';
    if (prescriptionLater) return 'Power: send later';
    return 'Power: needed';
  }

  /// Prescription status, or null when the lens type needs none.
  String? get prescriptionNote {
    if (!requiresPrescription) return null;
    if (prescriptionOnFile) return 'Prescription on file';
    if (prescriptionLater) return "You'll send your prescription later";
    return null;
  }
}

/// Delivery quote the cart returns (`CartView.delivery`). Every figure is the
/// server's, computed from the admin-set delivery settings.
class DeliveryQuote {
  const DeliveryQuote({
    required this.deliveryFeeKes,
    required this.flatFeeKes,
    required this.freeDelivery,
    required this.pickupInStore,
    required this.nairobiSameDay,
    this.freeOverKes,
    this.remainingForFreeKes,
  });

  /// Fee for home delivery at the current subtotal.
  final num deliveryFeeKes;
  final num flatFeeKes;
  final num? freeOverKes;
  final bool freeDelivery;
  final num? remainingForFreeKes;
  final bool pickupInStore;
  final bool nairobiSameDay;

  static DeliveryQuote? fromJson(dynamic raw) {
    if (raw is! Map) return null;
    return DeliveryQuote(
      deliveryFeeKes: raw['deliveryFeeKes'] as num? ?? 0,
      flatFeeKes: raw['flatFeeKes'] as num? ?? 0,
      freeOverKes: raw['freeOverKes'] as num?,
      freeDelivery: raw['freeDelivery'] as bool? ?? false,
      remainingForFreeKes: raw['remainingForFreeKes'] as num?,
      pickupInStore: raw['pickupInStore'] as bool? ?? true,
      nairobiSameDay: raw['nairobiSameDay'] as bool? ?? false,
    );
  }

  /// "Add KSh 1,500 more for free delivery" / "You qualify for free delivery".
  String? get progressMessage {
    if (freeOverKes == null) return null;
    final num left = remainingForFreeKes ?? 0;
    return left > 0
        ? 'Add ${formatKes(left)} more for free delivery'
        : 'You qualify for free delivery';
  }

  /// 0..1 progress towards the free-delivery threshold.
  double get progress {
    final num? over = freeOverKes;
    if (over == null || over <= 0) return 1;
    final num left = remainingForFreeKes ?? 0;
    return ((over - left) / over).clamp(0, 1).toDouble();
  }
}
