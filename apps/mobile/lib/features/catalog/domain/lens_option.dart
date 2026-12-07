/// One lens configurator choice (`GET /lens-options`, migration 0058).
///
/// Prices are whole KES set by the owner in the admin panel. The app shows
/// them so the customer sees a live price, but never sends one: the cart takes
/// ids only and the API (and `place_order`) price the choice themselves.
class LensOption {
  const LensOption({
    required this.id,
    required this.code,
    required this.kind,
    required this.name,
    required this.priceKes,
    required this.requiresPrescription,
    this.description,
  });

  final String id;
  final String code;

  /// `vision` (pick exactly one) or `coating` (pick any).
  final String kind;
  final String name;
  final String? description;
  final num priceKes;
  final bool requiresPrescription;

  bool get isVision => kind == 'vision';
  bool get isCoating => kind == 'coating';

  /// "Frame only" — coatings need a lens, so they are hidden for it.
  bool get isFrameOnly => code == 'frame_only';

  factory LensOption.fromJson(Map<String, dynamic> json) => LensOption(
    id: json['id'] as String? ?? '',
    code: json['code'] as String? ?? '',
    kind: json['kind'] as String? ?? 'vision',
    name: json['name'] as String? ?? '',
    description: json['description'] as String?,
    priceKes: json['priceKes'] as num? ?? 0,
    requiresPrescription: json['requiresPrescription'] as bool? ?? false,
  );
}

/// What the customer picked on the product page.
class LensChoice {
  const LensChoice({
    required this.vision,
    this.coatings = const <LensOption>[],
    this.prescriptionId,
    this.prescriptionLater = false,
  });

  final LensOption vision;
  final List<LensOption> coatings;
  final String? prescriptionId;
  final bool prescriptionLater;

  /// Per-pair lens price for display: vision + coatings.
  num get lensPriceKes => coatings.fold<num>(
    vision.priceKes,
    (num sum, LensOption c) => sum + c.priceKes,
  );

  /// A prescription-lens choice needs a prescription or "send it later".
  bool get isComplete =>
      !vision.requiresPrescription ||
      prescriptionLater ||
      prescriptionId != null;

  LensChoice copyWith({
    LensOption? vision,
    List<LensOption>? coatings,
    String? prescriptionId,
    bool clearPrescription = false,
    bool? prescriptionLater,
  }) => LensChoice(
    vision: vision ?? this.vision,
    coatings: coatings ?? this.coatings,
    prescriptionId: clearPrescription
        ? null
        : (prescriptionId ?? this.prescriptionId),
    prescriptionLater: prescriptionLater ?? this.prescriptionLater,
  );

  /// The `lens` body of `POST /cart/items` — ids only.
  Map<String, dynamic> toJson() => <String, dynamic>{
    'visionId': vision.id,
    'coatingIds': vision.isFrameOnly
        ? <String>[]
        : coatings.map((LensOption c) => c.id).toList(),
    if (vision.requiresPrescription && prescriptionId != null)
      'prescriptionId': prescriptionId,
    if (vision.requiresPrescription && prescriptionId == null)
      'prescriptionLater': prescriptionLater,
  };
}

/// A saved prescription the customer can attach, as listed by
/// `GET /prescriptions` — only what the picker needs.
class SavedPrescriptionRef {
  const SavedPrescriptionRef({required this.id, required this.createdAt});

  final String id;
  final DateTime? createdAt;

  factory SavedPrescriptionRef.fromJson(Map<String, dynamic> json) =>
      SavedPrescriptionRef(
        id: json['id'] as String? ?? '',
        createdAt: DateTime.tryParse(json['created_at'] as String? ?? ''),
      );
}
