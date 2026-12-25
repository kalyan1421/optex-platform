import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show FutureProviderFamily;

import '../../../core/providers.dart';
import '../data/issued_prescriptions_repository.dart';
import '../domain/issued_prescription.dart';

final Provider<IssuedPrescriptionsRepository>
issuedPrescriptionsRepositoryProvider = Provider<IssuedPrescriptionsRepository>(
  (Ref ref) => IssuedPrescriptionsRepository(ref.watch(apiClientProvider)),
);

/// The caller's issued prescriptions. Auto-disposed: health data is not kept
/// in memory once the customer leaves the screen.
final FutureProvider<List<IssuedPrescription>> issuedPrescriptionsProvider =
    FutureProvider.autoDispose<List<IssuedPrescription>>((Ref ref) async {
      loadForCustomer(ref, issuedPrescriptionsProvider);
      return ref.watch(issuedPrescriptionsRepositoryProvider).list();
    });

/// One issued prescription, by id.
final FutureProviderFamily<IssuedPrescription?, String>
issuedPrescriptionProvider = FutureProvider.autoDispose
    .family<IssuedPrescription?, String>((Ref ref, String id) async {
      loadForCustomer(ref, issuedPrescriptionProvider);
      return ref.watch(issuedPrescriptionsRepositoryProvider).get(id);
    });
