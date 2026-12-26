import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers.dart';
import '../../support/request_ids.dart';
import '../domain/lens_option.dart';
import 'manual_power.dart';

/// The lens flow's prescription calls: the customer's saved prescriptions
/// and saving one they type in.
///
/// Read straight from the API rather than through the clinical slice so the
/// catalog does not depend on it.
class LensPowerRepository {
  LensPowerRepository(this._api, {DateTime Function()? clock})
    : _clock = clock ?? DateTime.now;

  final ApiClient _api;
  final DateTime Function() _clock;
  final RequestIds _unconfirmed = RequestIds();

  /// Every prescription the customer can attach to lenses, newest first:
  /// their uploads and typed-in ones (`GET /prescriptions`) and the ones an
  /// Optex optometrist issued them (`GET /prescriptions/issued`), leaving out
  /// issued ones that were replaced or have expired.
  Future<List<SavedPrescriptionRef>> savedPrescriptions() async {
    // Both at once; `Future.wait` rethrows the first failure as it was
    // thrown (an ApiException the error view can read) and handles the other.
    final List<List<dynamic>> rows = await Future.wait<List<dynamic>>(
      <Future<List<dynamic>>>[
        _ownRows(),
        _api.get<List<dynamic>>('/prescriptions/issued'),
      ],
    );
    final List<dynamic> own = rows[0];
    final List<dynamic> issued = rows[1];
    final DateTime now = _clock();
    final List<SavedPrescriptionRef> all = <SavedPrescriptionRef>[
      ...own.whereType<Map<String, dynamic>>().map(
        SavedPrescriptionRef.fromJson,
      ),
      ...issued
          .whereType<Map<String, dynamic>>()
          .map(
            (Map<String, dynamic> j) =>
                SavedPrescriptionRef.fromIssuedJson(j, now: now),
          )
          .nonNulls,
    ].where((SavedPrescriptionRef p) => p.id.isNotEmpty).toList();
    all.sort((SavedPrescriptionRef a, SavedPrescriptionRef b) {
      final DateTime? x = a.createdAt;
      final DateTime? y = b.createdAt;
      if (x == null || y == null) return x == null ? 1 : -1;
      return y.compareTo(x);
    });
    return all;
  }

  /// Saves a typed-in prescription (`POST /prescriptions/manual`) and returns
  /// it as saved. Sent again with the same values after a lost answer, it is
  /// stored once.
  Future<SavedPrescriptionRef> saveManual(ManualPowerInput input) async {
    final Map<String, dynamic> body = input.toJson();
    final Map<String, dynamic> row = await _unconfirmed.send(
      jsonEncode(body),
      (String requestId) => _api.post<Map<String, dynamic>>(
        '/prescriptions/manual?requestId=$requestId',
        body: body,
      ),
    );
    return SavedPrescriptionRef.fromJson(row);
  }

  /// `GET /prescriptions` answers 403 for a signed-in account that has no
  /// customer profile yet; that account simply has nothing saved.
  Future<List<dynamic>> _ownRows() async {
    try {
      return await _api.get<List<dynamic>>('/prescriptions');
    } on ApiException catch (e) {
      if (e.isForbidden) return const <dynamic>[];
      rethrow;
    }
  }
}

final Provider<LensPowerRepository> lensPowerRepositoryProvider =
    Provider<LensPowerRepository>(
      (Ref ref) => LensPowerRepository(ref.watch(apiClientProvider)),
    );
