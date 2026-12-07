import '../../../core/network/api_client.dart';
import '../domain/issued_prescription.dart';

/// `/prescriptions/issued` — prescriptions issued by an Optex optometrist
/// (CR-01 R5). Scoped server-side to the caller; another customer's id is a
/// 404. Read-only: nothing on the client can change a signed prescription.
class IssuedPrescriptionsRepository {
  const IssuedPrescriptionsRepository(this._api);

  final ApiClient _api;

  static const String _base = '/prescriptions/issued';

  /// Newest first. Rows that fail to parse are dropped rather than crashing
  /// the list.
  Future<List<IssuedPrescription>> list() async {
    final dynamic data = await _api.get<dynamic>(_base);
    if (data is! List) return const <IssuedPrescription>[];
    return data
        .whereType<Map<String, dynamic>>()
        .map(IssuedPrescription.fromJson)
        .whereType<IssuedPrescription>()
        .toList(growable: false);
  }

  Future<IssuedPrescription?> get(String id) async {
    final Map<String, dynamic> data = await _api.get<Map<String, dynamic>>(
      '$_base/${Uri.encodeComponent(id)}',
    );
    return IssuedPrescription.fromJson(data);
  }

  /// A short-lived signed URL for the server-rendered PDF. Open it straight
  /// away: it expires about a minute after it is issued.
  Future<String?> pdfUrl(String id) async {
    final Map<String, dynamic> data = await _api.get<Map<String, dynamic>>(
      '$_base/${Uri.encodeComponent(id)}/pdf',
    );
    final Object? url = data['url'];
    return url is String && url.isNotEmpty ? url : null;
  }
}
