import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers.dart';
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

/// The signed-in customer's saved prescriptions, for the "use a saved
/// prescription" step. Read straight from `GET /prescriptions` rather than
/// through the clinical slice so the catalog does not import it; empty when
/// signed out.
final FutureProvider<List<SavedPrescriptionRef>> lensPrescriptionsProvider =
    FutureProvider<List<SavedPrescriptionRef>>((Ref ref) async {
      final bool signedIn = ref.watch(
        authControllerProvider.select((AuthState s) => s.isAuthenticated),
      );
      if (!signedIn) return const <SavedPrescriptionRef>[];
      final List<dynamic> rows = await ref
          .watch(apiClientProvider)
          .get<List<dynamic>>('/prescriptions');
      return rows
          .whereType<Map<String, dynamic>>()
          .map(SavedPrescriptionRef.fromJson)
          .toList();
    });
