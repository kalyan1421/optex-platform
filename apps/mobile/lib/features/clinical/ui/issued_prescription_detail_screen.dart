import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../domain/issued_prescription.dart';
import '../domain/nairobi_time.dart';
import '../state/issued_prescriptions_providers.dart';
import 'issued_prescriptions_screen.dart';
import 'widgets/clinical_chrome.dart';
import 'widgets/measurement_table.dart';

/// One issued prescription (CR-01 R5): the full grid, VA, recommendations,
/// who signed it, and "Use this prescription" to shop for lenses.
class IssuedPrescriptionDetailScreen extends ConsumerWidget {
  const IssuedPrescriptionDetailScreen({super.key, required this.id});

  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<IssuedPrescription?> async = ref.watch(
      issuedPrescriptionProvider(id),
    );
    return Scaffold(
      appBar: AppBar(title: const Text('Prescription')),
      body: async.when(
        loading: () => const AppLoading(label: 'Loading prescription'),
        error: (Object error, StackTrace _) => AppErrorView(
          error: error,
          onRetry: () => ref.invalidate(issuedPrescriptionProvider(id)),
        ),
        data: (IssuedPrescription? rx) => rx == null
            ? const AppEmptyState(
                title: 'Prescription not found',
                message: 'It may have been removed from your account.',
                icon: Icons.search_off_outlined,
              )
            : _Detail(rx: rx),
      ),
    );
  }
}

class _Detail extends StatelessWidget {
  const _Detail({required this.rx});

  final IssuedPrescription rx;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final TextStyle? muted = theme.textTheme.bodySmall?.copyWith(
      color: theme.colorScheme.outline,
    );
    return ListView(
      padding: const EdgeInsets.all(AppSpacing.md),
      children: <Widget>[
        ClinicalCard(
          title: rx.number,
          trailing: IssuedStatusPill(rx: rx),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              if (rx.patientName != null)
                Text(rx.patientName!, style: theme.textTheme.titleSmall),
              Text(
                'Issued ${formatLongDate(rx.signedAt)} by ${rx.issuedByName}',
                style: muted,
              ),
              if (rx.branch != null) Text(rx.branch!.name, style: muted),
              Text('Valid until ${rx.validUntil}', style: muted),
              const SizedBox(height: AppSpacing.md),
              IssuedRxTable(rx: rx),
              const SizedBox(height: AppSpacing.sm),
              if (rx.pd != null)
                Text(
                  'Binocular PD ${formatPlain(rx.pd, decimals: 1)} mm',
                  style: muted,
                ),
              if (rx.vaOd != null || rx.vaOs != null)
                Text(
                  'Visual acuity  R ${rx.vaOd ?? '—'}  ·  L ${rx.vaOs ?? '—'}',
                  style: muted,
                ),
            ],
          ),
        ),
        if (rx.recommendations != null) ...<Widget>[
          const SizedBox(height: AppSpacing.md),
          ClinicalCard(
            title: 'Recommendations',
            child: Text(rx.recommendations!),
          ),
        ],
        if (rx.isSuperseded) ...<Widget>[
          const SizedBox(height: AppSpacing.md),
          Text(
            'Your optometrist amended this prescription. Use the newer one in '
            'your list.',
            style: theme.textTheme.bodyMedium,
          ),
        ],
        const SizedBox(height: AppSpacing.lg),
        if (rx.isUsableAt(DateTime.now()))
          FilledButton.icon(
            // A lens configurator is being built separately; until it reads
            // this, the customer lands on the eyeglasses listing.
            onPressed: () => context.push(Routes.categoryOf('eyeglasses')),
            icon: const Icon(Icons.shopping_bag_outlined),
            label: const Text('Use this prescription'),
          ),
        const SizedBox(height: AppSpacing.sm),
        Text(
          'Show this screen or quote ${rx.number} at any Optex branch.',
          style: muted,
          textAlign: TextAlign.center,
        ),
      ],
    );
  }
}
