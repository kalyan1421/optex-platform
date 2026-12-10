import '../../../core/models/money.dart';
import 'clinical_json.dart';

/// A bookable consultation type, from the public
/// `GET /appointments/consultation-types` (R5 follow-ups).
///
/// The fee is informational: the eye test is not free and the customer pays
/// at the branch (owner, 2026-12-10). A fee of 0 means the amount has not been
/// set in admin yet, so it is left out, never shown as "free".
class ConsultationTypeOption {
  const ConsultationTypeOption({
    required this.id,
    required this.name,
    required this.durationMinutes,
    required this.feeKes,
  });

  final String id;
  final String name;
  final int durationMinutes;
  final double feeKes;

  bool get showFee => feeKes > 0;

  /// How the visit is paid for, with the amount when one is set.
  String get paymentLabel => showFee
      ? '${formatKes(feeKes)}, paid at the branch'
      : 'Paid at the branch';

  /// Inactive or unparseable rows return null and are dropped by the caller.
  static ConsultationTypeOption? fromJson(Map<String, dynamic> json) {
    final String? id = asText(json['id']);
    final String? name = asText(json['name']);
    if (id == null || name == null) return null;
    if (json['active'] == false) return null;
    return ConsultationTypeOption(
      id: id,
      name: name,
      durationMinutes: asInt(json['duration_minutes']) ?? 0,
      feeKes: asDouble(json['fee_kes']) ?? 0,
    );
  }
}

/// An optometrist the customer may ask for, from the public
/// `GET /appointments/optometrists?branchId=`. Only an id and a display name:
/// nothing else about staff is exposed to customers.
class OptometristOption {
  const OptometristOption({required this.id, required this.name});

  final String id;
  final String name;

  static OptometristOption? fromJson(Map<String, dynamic> json) {
    final String? id = asText(json['id']);
    final String? name = asText(json['name']);
    if (id == null || name == null) return null;
    return OptometristOption(id: id, name: name);
  }
}

/// The current health-data consent text and whether the caller has accepted
/// this version, from `GET /consents/health-data`.
class HealthConsent {
  const HealthConsent({
    required this.version,
    required this.title,
    required this.body,
    required this.acceptLabel,
    required this.accepted,
  });

  final String version;
  final String title;
  final List<String> body;
  final String acceptLabel;
  final bool accepted;

  static HealthConsent? fromJson(Map<String, dynamic> json) {
    final String? version = asText(json['version']);
    if (version == null) return null;
    return HealthConsent(
      version: version,
      title: asText(json['title']) ?? 'Your eye-health information',
      body: asTextList(json['body']),
      acceptLabel: asText(json['acceptLabel']) ?? 'I agree',
      accepted: json['accepted'] == true,
    );
  }
}
