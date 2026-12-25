import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../catalog/state/lens_providers.dart'
    show chosenPrescriptionProvider;
import '../domain/issued_prescription.dart';
import '../domain/nairobi_time.dart';
import '../state/issued_prescriptions_providers.dart';
import 'issued_prescriptions_screen.dart';
import 'widgets/clinical_chrome.dart';
import 'widgets/measurement_table.dart';
import 'widgets/rx_source.dart';
import '../../support/fallback_back.dart';
import '../../support/open_route.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';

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
      appBar: AppBar(
        leading: fallbackBack(context, Routes.issuedPrescriptions),
        title: const Text('Prescription'),
      ),
      body: async.when(
        loading: () => const ClinicalListSkeleton(
          count: 2,
          cardHeight: 220,
          label: 'Loading prescription',
        ),
        error: (Object error, StackTrace _) => AppErrorView(
          error: error,
          onRetry: () => ref.invalidate(issuedPrescriptionProvider(id)),
        ),
        data: (IssuedPrescription? rx) => rx == null
            ? const AnimatedEmptyState(
                art: EmptyArt.prescriptions,
                title: 'Prescription not found',
                message: 'It may have been removed from your account.',
              )
            : _Detail(rx: rx),
      ),
    );
  }
}

class _Detail extends ConsumerWidget {
  const _Detail({required this.rx});

  final IssuedPrescription rx;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final TextStyle? muted = theme.textTheme.bodySmall?.copyWith(
      color: theme.colorScheme.onSurfaceVariant,
    );
    return ListView(
      padding: const EdgeInsets.all(AppSpacing.md),
      children: <Widget>[
        ClinicalCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              RxCardHeader(
                source: RxSource.issued,
                status: IssuedStatusPill(rx: rx),
                title: rx.number,
                large: true,
              ),
              if (rx.patientName != null) ...<Widget>[
                const SizedBox(height: AppSpacing.xs),
                Text(rx.patientName!, style: theme.textTheme.titleSmall),
              ],
              const SizedBox(height: AppSpacing.sm),
              DetailRow(
                label: 'Issued',
                value: formatLongDate(rx.signedAt),
                icon: AppIcons.calendar,
              ),
              DetailRow(
                label: 'Optometrist',
                value:
                    '${rx.issuedByName}\n'
                    'Reg. No. ${rx.issuedByRegistration ?? 'not recorded'}',
                icon: AppIcons.user,
              ),
              if (rx.branch != null)
                DetailRow(
                  label: 'Branch',
                  value: rx.branch!.name,
                  icon: AppIcons.pin,
                ),
              DetailRow(
                label: 'Valid until',
                value: rx.validUntil,
                icon: AppIcons.clock,
              ),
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
          const InlineNotice(
            tone: StatusTone.muted,
            message:
                'Your optometrist amended this prescription. Use the newer '
                'one in your list.',
          ),
        ],
        const SizedBox(height: AppSpacing.lg),
        if (rx.isUsableAt(DateTime.now()))
          FilledButton.icon(
            // Pick a frame next; its lens step then has this one selected.
            onPressed: () {
              ref.read(chosenPrescriptionProvider.notifier).choose(rx.id);
              openRoute(context, Routes.categoryOf('eyeglasses'));
            },
            icon: const Icon(AppIcons.eyeglasses),
            label: const Text('Use this prescription'),
          ),
        const SizedBox(height: AppSpacing.sm),
        _PdfButton(id: rx.id),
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

/// Opens the server-rendered PDF in the system viewer, from where the customer
/// can save or share it. The signed URL lives about a minute, so it is fetched
/// on tap and opened straight away.
class _PdfButton extends ConsumerStatefulWidget {
  const _PdfButton({required this.id});

  final String id;

  @override
  ConsumerState<_PdfButton> createState() => _PdfButtonState();
}

class _PdfButtonState extends ConsumerState<_PdfButton> {
  bool _busy = false;

  Future<void> _open() async {
    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    setState(() => _busy = true);
    String? error;
    try {
      final String? url = await ref
          .read(issuedPrescriptionsRepositoryProvider)
          .pdfUrl(widget.id);
      final Uri? uri = url == null ? null : Uri.tryParse(url);
      if (uri == null) {
        error = 'Could not prepare the PDF. Please try again.';
      } else if (!await launchUrl(uri, mode: LaunchMode.externalApplication)) {
        error = 'No app on this phone can open the PDF.';
      }
    } on ApiException catch (e) {
      error = e.message;
    } catch (_) {
      error = 'Could not open the PDF. Please try again.';
    }
    if (!mounted) return;
    setState(() => _busy = false);
    if (error != null) {
      messenger.showSnackBar(SnackBar(content: Text(error)));
    }
  }

  @override
  Widget build(BuildContext context) {
    return OutlinedButton.icon(
      onPressed: _busy ? null : _open,
      icon: const Icon(PhosphorIconsLight.filePdf),
      label: Text(_busy ? 'Preparing PDF…' : 'Download / share PDF'),
    );
  }
}
