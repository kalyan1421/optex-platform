import '../../../core/network/api_client.dart';
import '../domain/booking_options.dart';

/// `/consents/health-data` — the customer's consent to Optex processing their
/// eye-health data (Kenya DPA 2019, sensitive personal data). Accepted once per
/// consent version; a new version asks again.
class HealthConsentRepository {
  const HealthConsentRepository(this._api);

  final ApiClient _api;

  static const String _path = '/consents/health-data';

  Future<HealthConsent?> status() async {
    final Map<String, dynamic> data = await _api.get<Map<String, dynamic>>(
      _path,
    );
    return HealthConsent.fromJson(data);
  }

  /// Records acceptance of [version]. A 409 `CONSENT_VERSION_OUTDATED` means
  /// the text changed while the customer was reading it.
  Future<void> accept(String version) async {
    await _api.post<dynamic>(
      _path,
      body: <String, dynamic>{'version': version},
    );
  }
}
