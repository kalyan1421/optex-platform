import 'clinical_json.dart';

/// The issuing branch, as embedded on an issued prescription.
class IssuingBranch {
  const IssuingBranch({required this.name, this.address, this.phone});

  final String name;
  final String? address;
  final String? phone;

  static IssuingBranch? fromJson(dynamic json) {
    final dynamic row = json is List && json.isNotEmpty ? json.first : json;
    if (row is! Map<String, dynamic>) return null;
    final String? name = asText(row['name']);
    if (name == null) return null;
    return IssuingBranch(
      name: name,
      address: asText(row['address']),
      phone: asText(row['phone']),
    );
  }
}

/// A prescription an Optex optometrist issued after an eye test (CR-01 R5),
/// from `GET /prescriptions/issued` and `GET /prescriptions/issued/:id`.
///
/// Distinct from [Prescription] (an upload): there is no file, it is signed by
/// a named optometrist, it carries ADD and PD per eye, and it has a validity
/// date. It can be superseded when the optometrist amends the consultation it
/// came from — the old one stays readable but should not be used for lenses.
class IssuedPrescription {
  const IssuedPrescription({
    required this.id,
    required this.number,
    required this.issuedByName,
    this.issuedByRegistration,
    required this.signedAt,
    required this.validUntil,
    this.sphereOd,
    this.sphereOs,
    this.cylOd,
    this.cylOs,
    this.axisOd,
    this.axisOs,
    this.addOd,
    this.addOs,
    this.pdOd,
    this.pdOs,
    this.pd,
    this.vaOd,
    this.vaOs,
    this.recommendations,
    this.supersededAt,
    this.branch,
    this.patientName,
  });

  final String id;

  /// e.g. `RX-261207-K7Q2MZ` — what the customer quotes at a branch.
  final String number;
  final String issuedByName;

  /// The optometrist's registration number, or null when it was not recorded.
  final String? issuedByRegistration;
  final DateTime signedAt;

  /// Last valid day, a Nairobi calendar date (`YYYY-MM-DD`).
  final String validUntil;

  final double? sphereOd;
  final double? sphereOs;
  final double? cylOd;
  final double? cylOs;
  final int? axisOd;
  final int? axisOs;
  final double? addOd;
  final double? addOs;
  final double? pdOd;
  final double? pdOs;

  /// Binocular PD.
  final double? pd;
  final String? vaOd;
  final String? vaOs;
  final String? recommendations;
  final DateTime? supersededAt;
  final IssuingBranch? branch;

  /// Only on the detail endpoint.
  final String? patientName;

  bool get isSuperseded => supersededAt != null;

  /// True once [validUntil] is before today in Nairobi.
  bool isExpiredAt(DateTime now) {
    final DateTime nairobi = now.toUtc().add(const Duration(hours: 3));
    final String today =
        '${nairobi.year.toString().padLeft(4, '0')}-'
        '${nairobi.month.toString().padLeft(2, '0')}-'
        '${nairobi.day.toString().padLeft(2, '0')}';
    return validUntil.compareTo(today) < 0;
  }

  /// Whether lenses can be ordered against it.
  bool isUsableAt(DateTime now) => !isSuperseded && !isExpiredAt(now);

  static IssuedPrescription? fromJson(Map<String, dynamic> json) {
    final String? id = asText(json['id']);
    final String? number = asText(json['prescription_number']);
    final DateTime? signedAt = asUtcTime(json['signed_at']);
    final String? validUntil = asText(json['valid_until']);
    if (id == null ||
        number == null ||
        signedAt == null ||
        validUntil == null) {
      return null;
    }
    return IssuedPrescription(
      id: id,
      number: number,
      issuedByName: asText(json['issued_by_name']) ?? 'Optometrist',
      issuedByRegistration: asText(json['issued_by_registration']),
      signedAt: signedAt,
      validUntil: validUntil.length >= 10
          ? validUntil.substring(0, 10)
          : validUntil,
      sphereOd: asDouble(json['sphere_od']),
      sphereOs: asDouble(json['sphere_os']),
      cylOd: asDouble(json['cyl_od']),
      cylOs: asDouble(json['cyl_os']),
      axisOd: asInt(json['axis_od']),
      axisOs: asInt(json['axis_os']),
      addOd: asDouble(json['add_od']),
      addOs: asDouble(json['add_os']),
      pdOd: asDouble(json['pd_od']),
      pdOs: asDouble(json['pd_os']),
      pd: asDouble(json['pd']),
      vaOd: asText(json['va_od']),
      vaOs: asText(json['va_os']),
      recommendations: asText(json['recommendations']),
      supersededAt: asUtcTime(json['superseded_at']),
      branch: IssuingBranch.fromJson(json['branch']),
      patientName: asText(json['patient_name']),
    );
  }
}
