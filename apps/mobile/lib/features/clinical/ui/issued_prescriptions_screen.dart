import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/ui_kit.dart';
import '../domain/issued_prescription.dart';
import '../domain/nairobi_time.dart';
import '../state/issued_prescriptions_providers.dart';
import 'widgets/clinical_chrome.dart';
import 'widgets/measurement_table.dart';
import 'widgets/rx_source.dart';
import '../../../core/reloading.dart';

/// Prescriptions issued by an Optex optometrist after an eye test (CR-01 R5).
/// What the customer sent us themselves lives on [Routes.prescriptions].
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
        title: const Text('Issued prescriptions'),
      ),
      body: KeptContent<List<IssuedPrescription>>(
        value: async,
        builder:
            (
              BuildContext context,
              List<IssuedPrescription>? items,
              Object? error,
            ) {
              if (items == null) {
                return error == null
                    ? const ClinicalListSkeleton(
                        cardHeight: 196,
                        label: 'Loading your prescriptions',
                      )
                    : AppErrorView(
                        error: error,
                        onRetry: () =>
                            ref.invalidate(issuedPrescriptionsProvider),
                      );
              }
              return RefreshIndicator(
                onRefresh: () => pullToRefresh(
                  context,
                  () => ref.refresh(issuedPrescriptionsProvider.future),
                ),
                child: items.isEmpty
                    ? RefreshableEmpty(
                        child: AnimatedEmptyState(
                          art: EmptyArt.prescriptions,
                          title: 'No prescriptions yet',
                          message:
                              'After your eye test, the prescription your '
                              'optometrist issues appears here.',
                          action: FilledButton.icon(
                            onPressed: () =>
                                context.push(Routes.appointmentBooking),
                            icon: const Icon(AppIcons.calendar, size: 18),
                            label: const Text('Book an eye test'),
                          ),
                        ),
                      )
                    : ListView.separated(
                        padding: const EdgeInsets.all(AppSpacing.md),
                        itemCount: items.length,
                        separatorBuilder: (BuildContext _, int _) =>
                            const SizedBox(height: AppSpacing.md),
                        itemBuilder: (BuildContext context, int i) =>
                            FadeSlideIn(
                              index: i,
                              child: IssuedPrescriptionCard(rx: items[i]),
                            ),
                      ),
              );
            },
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

/// One issued prescription: number, source tag, status, who signed it and
/// where, and the compact grid. Tapping opens the full record.
class IssuedPrescriptionCard extends StatelessWidget {
  const IssuedPrescriptionCard({super.key, required this.rx});

  final IssuedPrescription rx;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return ClinicalCard(
      onTap: () => context.push(Routes.issuedPrescriptionOf(rx.id)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          RxCardHeader(
            source: RxSource.issued,
            status: IssuedStatusPill(rx: rx),
            title: rx.number,
            subtitle:
                '${formatShortDate(rx.signedAt)} · ${rx.issuedByName}'
                '${rx.branch != null ? ' · ${rx.branch!.name}' : ''}',
          ),
          const SizedBox(height: AppSpacing.md),
          IssuedRxTable(rx: rx),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: <Widget>[
              Text(
                'See details',
                style: theme.textTheme.labelLarge?.copyWith(
                  color: theme.colorScheme.primary,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(width: AppSpacing.xs),
              Icon(
                AppIcons.chevronRight,
                size: 16,
                color: theme.colorScheme.primary,
              ),
            ],
          ),
        ],
      ),
    );
  }
}
