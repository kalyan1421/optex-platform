import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers.dart';
import '../data/health_consent_repository.dart';
import '../domain/booking_options.dart';
import 'clinical_providers.dart';

/// Active consultation types. A failure (an API deployed before the R5
/// follow-ups, or offline) yields an empty list, so the wizard simply hides
/// the picker and books with the server's default type.
final FutureProvider<List<ConsultationTypeOption>> consultationTypesProvider =
    FutureProvider<List<ConsultationTypeOption>>((Ref ref) async {
      try {
        return await ref
            .watch(appointmentsRepositoryProvider)
            .consultationTypes();
      } catch (_) {
        return const <ConsultationTypeOption>[];
      }
    });

/// Optometrists at a branch, for the optional "who would you like to see"
/// picker. Empty on failure for the same reason as [consultationTypesProvider].
final branchOptometristsProvider = FutureProvider.autoDispose
    .family<List<OptometristOption>, String>((Ref ref, String branchId) async {
      try {
        return await ref
            .watch(appointmentsRepositoryProvider)
            .optometrists(branchId);
      } catch (_) {
        return const <OptometristOption>[];
      }
    });

final Provider<HealthConsentRepository> healthConsentRepositoryProvider =
    Provider<HealthConsentRepository>(
      (Ref ref) => HealthConsentRepository(ref.watch(apiClientProvider)),
    );

/// The consent version this session knows the customer has accepted, so the
/// status call is made at most once per session after acceptance. Null until
/// known. A new consent version on the server is caught the next time the app
/// starts, or by the 409 `CONSENT_VERSION_OUTDATED` on accept.
///
/// Rebuilt (and so emptied) whenever the signed-in user changes, so one
/// customer's acceptance never carries over to another on a shared handset.
class HealthConsentCache extends Notifier<String?> {
  @override
  String? build() {
    ref.watch(authControllerProvider.select((AuthState s) => s.user?.id));
    return null;
  }

  void markAccepted(String version) => state = version;

  void clear() => state = null;
}

final NotifierProvider<HealthConsentCache, String?> healthConsentCacheProvider =
    NotifierProvider<HealthConsentCache, String?>(HealthConsentCache.new);
