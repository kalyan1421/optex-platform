import 'json.dart';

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

  /// The description split into short points for a lens card: one per line,
  /// or one per sentence when the owner wrote a single paragraph. Never
  /// invents a point the description does not contain.
  List<String> get descriptionPoints {
    final String? text = description?.trim();
    if (text == null || text.isEmpty) return const <String>[];
    final List<String> lines = text
        .split(RegExp(r'\n+'))
        .map((String l) => l.replaceFirst(RegExp(r'^[-•*]\s*'), '').trim())
        .where((String l) => l.isNotEmpty)
        .toList();
    if (lines.length > 1) return lines;
    return text
        .split(RegExp(r'(?<=[.!?])\s+(?=[A-Z0-9])'))
        .map((String s) => s.trim())
        .where((String s) => s.isNotEmpty)
        .toList();
  }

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

/// What the customer picked in the lens flow.
class LensChoice {
  const LensChoice({
    required this.vision,
    this.coatings = const <LensOption>[],
    this.prescriptionId,
    this.prescriptionLater = false,
    this.prescription,
  });

  final LensOption vision;
  final List<LensOption> coatings;
  final String? prescriptionId;
  final bool prescriptionLater;

  /// The saved prescription behind [prescriptionId], when the lens flow knows
  /// it — so the bag can show the power that is attached without another
  /// request. Display only: the cart is sent the id.
  final SavedPrescriptionRef? prescription;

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
    SavedPrescriptionRef? prescription,
    bool clearPrescription = false,
    bool? prescriptionLater,
  }) {
    final String? id = clearPrescription
        ? null
        : (prescription?.id ?? prescriptionId ?? this.prescriptionId);
    final SavedPrescriptionRef? ref = clearPrescription
        ? null
        : (prescription ??
              (this.prescription?.id == id ? this.prescription : null));
    return LensChoice(
      vision: vision ?? this.vision,
      coatings: coatings ?? this.coatings,
      prescriptionId: id,
      prescriptionLater: prescriptionLater ?? this.prescriptionLater,
      prescription: ref,
    );
  }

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

/// Where a saved prescription came from (`prescriptions.source`, migrations
/// 0066 and 0108).
enum PrescriptionSource {
  /// A photo or scan the customer uploaded.
  upload,

  /// Values the customer typed into the app.
  manual,

  /// Issued and signed by an Optex optometrist after an eye test.
  consultation,

  /// A value this build does not know; shown neutrally.
  unknown;

  static PrescriptionSource fromWire(String? value) => switch (value) {
    'upload' || null => PrescriptionSource.upload,
    'manual' => PrescriptionSource.manual,
    'consultation' => PrescriptionSource.consultation,
    _ => PrescriptionSource.unknown,
  };

  String get label => switch (this) {
    PrescriptionSource.upload => 'Uploaded photo',
    PrescriptionSource.manual => 'Typed in by you',
    PrescriptionSource.consultation => 'Optex eye test',
    PrescriptionSource.unknown => 'Saved prescription',
  };
}

/// One eye's power as written on a prescription.
class EyePower {
  const EyePower({this.sphere, this.cylinder, this.axis, this.add, this.pd});

  static const EyePower empty = EyePower();

  final double? sphere;
  final double? cylinder;
  final int? axis;
  final double? add;

  /// This eye's half of the pupillary distance, when given per eye.
  final double? pd;

  bool get isEmpty =>
      sphere == null &&
      cylinder == null &&
      axis == null &&
      add == null &&
      pd == null;
}

/// A saved prescription the customer can attach to prescription lenses:
/// an upload or a typed-in one from `GET /prescriptions`, or an issued one
/// from `GET /prescriptions/issued`.
class SavedPrescriptionRef {
  const SavedPrescriptionRef({
    required this.id,
    required this.createdAt,
    this.source = PrescriptionSource.upload,
    this.right = EyePower.empty,
    this.left = EyePower.empty,
    this.pd,
    this.inReview = false,
    this.reference,
  });

  final String id;

  /// When it was saved (or, for an issued one, signed).
  final DateTime? createdAt;
  final PrescriptionSource source;
  final EyePower right;
  final EyePower left;

  /// Pupillary distance for both eyes, when given as one number.
  final double? pd;

  /// Waiting for an optician to check it (`status = pending`).
  final bool inReview;

  /// A short reference the customer recognises: the prescription number of
  /// an issued one, and the optometrist who signed it.
  final String? reference;

  /// True once any power value is known. An uploaded photo has none until an
  /// optician reads it.
  bool get hasValues => !right.isEmpty || !left.isEmpty || pd != null;

  bool get hasAdd => right.add != null || left.add != null;

  bool get hasPdPerEye => right.pd != null || left.pd != null;

  /// A row of `GET /prescriptions` (or `POST /prescriptions/manual`).
  factory SavedPrescriptionRef.fromJson(Map<String, dynamic> json) =>
      SavedPrescriptionRef(
        id: json['id'] as String? ?? '',
        createdAt: DateTime.tryParse(json['created_at'] as String? ?? '')
            ?.toUtc(),
        source: PrescriptionSource.fromWire(asStringOrNull(json['source'])),
        right: _eye(json, 'od'),
        left: _eye(json, 'os'),
        pd: asDoubleOrNull(json['pd']),
        inReview: json['status'] == 'pending',
      );

  /// A row of `GET /prescriptions/issued`. Null when it should not be offered
  /// for new lenses: replaced by a later one, or past its valid-until date in
  /// Nairobi on [now].
  static SavedPrescriptionRef? fromIssuedJson(
    Map<String, dynamic> json, {
    required DateTime now,
  }) {
    final String? id = asStringOrNull(json['id']);
    if (id == null) return null;
    if (asStringOrNull(json['superseded_at']) != null) return null;
    final String? validUntil = asStringOrNull(json['valid_until']);
    if (validUntil != null && validUntil.length >= 10) {
      final DateTime nairobi = now.toUtc().add(const Duration(hours: 3));
      final String today =
          '${nairobi.year.toString().padLeft(4, '0')}-'
          '${nairobi.month.toString().padLeft(2, '0')}-'
          '${nairobi.day.toString().padLeft(2, '0')}';
      if (validUntil.substring(0, 10).compareTo(today) < 0) return null;
    }
    final List<String> reference = <String>[
      ?asStringOrNull(json['prescription_number']),
      ?asStringOrNull(json['issued_by_name']),
    ];
    return SavedPrescriptionRef(
      id: id,
      createdAt: DateTime.tryParse(asStringOrNull(json['signed_at']) ?? '')
          ?.toUtc(),
      source: PrescriptionSource.consultation,
      right: _eye(json, 'od'),
      left: _eye(json, 'os'),
      pd: asDoubleOrNull(json['pd']),
      reference: reference.isEmpty ? null : reference.join(' · '),
    );
  }

  static EyePower _eye(Map<String, dynamic> json, String eye) => EyePower(
    sphere: asDoubleOrNull(json['sphere_$eye']),
    cylinder: asDoubleOrNull(json['cyl_$eye']),
    axis: asIntOrNull(json['axis_$eye']),
    add: asDoubleOrNull(json['add_$eye']),
    pd: asDoubleOrNull(json['pd_$eye']),
  );
}
