import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../domain/issued_prescription.dart';
import '../domain/nairobi_time.dart';
import '../state/issued_prescriptions_providers.dart';
import 'widgets/clinical_chrome.dart';
import 'widgets/measurement_table.dart';
import '../../support/fallback_back.dart';

/// Account → My prescriptions (CR-01 R5): prescriptions issued by an Optex
/// optometrist after an eye test. Uploaded prescriptions stay on
/// [Routes.prescriptions].
class IssuedPrescriptionsScreen extends ConsumerWidget {
  const IssuedPrescriptionsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<List<IssuedPrescription>> async = ref.watch(
      issuedPrescriptionsProvider,
    );
    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.care),
        title: const Text('My prescriptions'),
      ),
      body: async.when(
        loading: () => const AppLoading(label: 'Loading your prescriptions'),
        error: (Object error, StackTrace _) => AppErrorView(
          error: error,
          onRetry: () => ref.invalidate(issuedPrescriptionsProvider),
        ),
        data: (List<IssuedPrescription> items) => RefreshIndicator(
          onRefresh: () async =>
              ref.refresh(issuedPrescriptionsProvider.future),
          child: items.isEmpty
              ? ListView(
                  padding: const EdgeInsets.symmetric(vertical: AppSpacing.xxl),
                  children: <Widget>[
                    AppEmptyState(
                      title: 'No prescriptions yet',
                      message:
                          'After your eye test, the prescription your '
                          'optometrist issues appears here.',
                      icon: Icons.visibility_outlined,
                      action: FilledButton.icon(
                        onPressed: () =>
                            context.push(Routes.appointmentBooking),
                        icon: const Icon(Icons.event_available_outlined),
                        label: const Text('Book an eye test'),
                      ),
                    ),
                  ],
                )
              : ListView.separated(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  itemCount: items.length,
                  separatorBuilder: (BuildContext _, int _) =>
                      const SizedBox(height: AppSpacing.md),
                  itemBuilder: (BuildContext context, int i) =>
                      IssuedPrescriptionCard(rx: items[i]),
                ),
        ),
      ),
    );
  }
}

/// Status pill for an issued prescription: superseded, expired or valid.
class IssuedStatusPill extends StatelessWidget {
  const IssuedStatusPill({super.key, required this.rx});

  final IssuedPrescription rx;

  @override
  Widget build(BuildContext context) {
    if (rx.isSuperseded) {
      return const StatusPill(label: 'Superseded', tone: StatusTone.muted);
    }
    if (rx.isExpiredAt(DateTime.now())) {
      return const StatusPill(label: 'Expired', tone: StatusTone.warning);
    }
    return const StatusPill(label: 'Valid', tone: StatusTone.positive);
  }
}

/// SPH / CYL / AXIS / ADD / PD per eye.
class IssuedRxTable extends StatelessWidget {
  const IssuedRxTable({super.key, required this.rx});

  final IssuedPrescription rx;

  @override
  Widget build(BuildContext context) => MeasurementTable(
    columns: const <String>['SPH', 'CYL', 'AXIS', 'ADD', 'PD'],
    rightEye: <String>[
      formatSigned(rx.sphereOd),
      formatSigned(rx.cylOd),
      formatPlain(rx.axisOd),
      formatSigned(rx.addOd),
      formatPlain(rx.pdOd, decimals: 1),
    ],
    leftEye: <String>[
      formatSigned(rx.sphereOs),
      formatSigned(rx.cylOs),
      formatPlain(rx.axisOs),
      formatSigned(rx.addOs),
      formatPlain(rx.pdOs, decimals: 1),
    ],
  );
}

class IssuedPrescriptionCard extends StatelessWidget {
  const IssuedPrescriptionCard({super.key, required this.rx});

  final IssuedPrescription rx;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return ClinicalCard(
      title: rx.number,
      trailing: IssuedStatusPill(rx: rx),
      onTap: () => context.push(Routes.issuedPrescriptionOf(rx.id)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            'Issued ${formatShortDate(rx.signedAt)} by ${rx.issuedByName}'
            '${rx.branch != null ? ' · ${rx.branch!.name}' : ''}',
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.outline,
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          IssuedRxTable(rx: rx),
        ],
      ),
    );
  }
}
