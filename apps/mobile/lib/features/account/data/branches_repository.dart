import '../../../core/network/api_client.dart';
import '../domain/branch.dart';

/// The public branch directory.
///
/// `GET /branches` is `@Public()` on the API and returns active branches only,
/// ordered by name — so an unauthenticated customer can find a shop before
/// they ever make an account, which is the whole point of the locator.
class BranchesRepository {
  const BranchesRepository(this._api);

  final ApiClient _api;

  Future<List<Branch>> list({String? query}) async {
    final List<dynamic> json = await _api.get<List<dynamic>>(
      '/branches',
      query: <String, dynamic>{
        'q': query?.trim().isEmpty ?? true ? null : query!.trim(),
      },
      auth: false,
    );
    return json
        .whereType<Map<String, dynamic>>()
        .map(Branch.fromJson)
        .toList(growable: false);
  }

  /// Why the branch is closed on [date] (`YYYY-MM-DD`, Nairobi), or null when
  /// nothing closes it.
  ///
  /// The branch row carries weekly hours only. Public holidays and one-off
  /// closures (migration 0087) reach customers through the public slots
  /// endpoint, which names the reason when a closure leaves no slot that day.
  /// That is the only place the API exposes them, so the locator asks it.
  Future<String?> closedReasonOn({
    required String branchId,
    required String date,
  }) async {
    final Map<String, dynamic> json = await _api.get<Map<String, dynamic>>(
      '/appointments/slots',
      query: <String, dynamic>{'branchId': branchId, 'date': date},
      auth: false,
    );
    final Object? reason = json['closedReason'];
    if (reason is! String || reason.trim().isEmpty) return null;
    return reason.trim();
  }
}
