import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers.dart';
import '../../clinical/state/prescription_outbox.dart';
import '../data/lens_power_repository.dart';
import '../domain/lens_option.dart';

/// Active lens options (public `GET /lens-options`), vision types first.
///
/// An empty list (or a failure) means the product page falls back to "frame
/// as sold" exactly as before the configurator existed.
final FutureProvider<List<LensOption>> lensOptionsProvider =
    FutureProvider<List<LensOption>>((Ref ref) async {
      final List<dynamic> rows = await ref
          .watch(apiClientProvider)
          .get<List<dynamic>>('/lens-options', auth: false);
      return rows
          .whereType<Map<String, dynamic>>()
          .map(LensOption.fromJson)
          .toList();
    });

/// Whether someone is signed in — the saved-prescription parts of the lens
/// flow only make sense for a signed-in customer.
final Provider<bool> lensSignedInProvider = Provider<bool>(
  (Ref ref) => ref.watch(
    authControllerProvider.select((AuthState s) => s.isAuthenticated),
  ),
);

/// The signed-in customer's saved prescriptions — uploads, typed-in ones and
/// those issued at an Optex eye test — newest first, with their power values.
/// Empty when signed out.
final FutureProvider<List<SavedPrescriptionRef>> lensPrescriptionsProvider =
    FutureProvider<List<SavedPrescriptionRef>>((Ref ref) async {
      // One customer's prescriptions must never be offered to the next.
      watchCustomer(ref, lensPrescriptionsProvider);
      if (!ref.watch(lensSignedInProvider)) {
        return const <SavedPrescriptionRef>[];
      }
      // Read again when a photo that was still sending has arrived.
      ref.watch(
        prescriptionOutboxProvider.select(
          (OutboxState s) => s.delivered.length,
        ),
      );
      return ref.watch(lensPowerRepositoryProvider).savedPrescriptions();
    });

/// The prescription the customer chose with "Use this prescription", for the
/// next pair of lenses they pick. Forgotten once used, and when somebody else
/// signs in.
final NotifierProvider<ChosenPrescription, String?> chosenPrescriptionProvider =
    NotifierProvider<ChosenPrescription, String?>(ChosenPrescription.new);

class ChosenPrescription extends Notifier<String?> {
  @override
  String? build() {
    ref.watch(customerIdProvider);
    return null;
  }

  void choose(String id) => state = id;

  void clear() => state = null;
}
