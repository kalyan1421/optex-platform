import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers.dart';
import '../data/issued_prescriptions_repository.dart';
import '../domain/issued_prescription.dart';

final Provider<IssuedPrescriptionsRepository>
issuedPrescriptionsRepositoryProvider = Provider<IssuedPrescriptionsRepository>(
  (Ref ref) => IssuedPrescriptionsRepository(ref.watch(apiClientProvider)),
);

/// The caller's issued prescriptions. Auto-disposed: health data is not kept
/// in memory once the customer leaves the screen.
final issuedPrescriptionsProvider =
    FutureProvider.autoDispose<List<IssuedPrescription>>(
      (Ref ref) => ref.watch(issuedPrescriptionsRepositoryProvider).list(),
    );

/// One issued prescription, by id.
final issuedPrescriptionProvider = FutureProvider.autoDispose
    .family<IssuedPrescription?, String>(
      (Ref ref, String id) =>
          ref.watch(issuedPrescriptionsRepositoryProvider).get(id),
    );
