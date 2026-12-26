import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/providers.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import '../domain/eye_record.dart';
import '../domain/issued_prescription.dart';
import '../domain/nairobi_time.dart';
import '../domain/prescription.dart';
import '../state/eye_care_providers.dart';
import '../state/issued_prescriptions_providers.dart';
import '../state/prescription_outbox.dart';
import '../state/prescriptions_providers.dart';
import 'issued_prescriptions_screen.dart';
import 'prescription_viewer.dart';
import 'widgets/clinical_chrome.dart';
import 'widgets/measurement_table.dart';
import 'widgets/rx_source.dart';

/// Every prescription on file, newest first, wherever it came from: issued by
/// an Optex optometrist, uploaded as a photo or PDF, or typed in on the
/// eye-health form. Each card says which.
///
/// The three lists come from three endpoints. They load side by side and fail
/// separately — a hiccup on one never hides the other two — and the screen
/// only falls back to a full error when nothing at all could be read.
class PrescriptionsScreen extends ConsumerStatefulWidget {
  const PrescriptionsScreen({super.key});

  @override
  ConsumerState<PrescriptionsScreen> createState() =>
      _PrescriptionsScreenState();
}

class _PrescriptionsScreenState extends ConsumerState<PrescriptionsScreen> {
  RxSource? _filter;

  void _retryAll() {
    ref
      ..invalidate(prescriptionsProvider)
      ..invalidate(issuedPrescriptionsProvider)
      ..invalidate(eyeRecordsProvider);
  }

  Future<void> _refresh() async {
    _retryAll();
    await Future.wait(
      <Future<Object?>>[
        ref.read(prescriptionsProvider.future).then<Object?>((_) => null),
        ref.read(issuedPrescriptionsProvider.future).then<Object?>((_) => null),
        ref.read(eyeRecordsProvider.future).then<Object?>((_) => null),
      ].map((Future<Object?> f) => f.catchError((Object _) => null)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final AsyncValue<List<Prescription>> uploaded = ref.watch(
      prescriptionsProvider,
    );
    final AsyncValue<List<IssuedPrescription>> issued = ref.watch(
      issuedPrescriptionsProvider,
    );
    final AsyncValue<List<EyeRecord>> records = ref.watch(eyeRecordsProvider);
    // Files still on their way up (background queue), newest first.
    final List<OutboxItem> pending = ref
        .watch(prescriptionOutboxProvider)
        .forUser(ref.watch(authControllerProvider).user?.id)
        .reversed
        .toList();
    final List<AsyncValue<Object>> all = <AsyncValue<Object>>[
      uploaded,
      issued,
      records,
    ];

    final List<_Entry> entries = <_Entry>[
      for (final IssuedPrescription rx
          in issued.ownValue ?? <IssuedPrescription>[])
        _IssuedEntry(rx),
      for (final Prescription p in uploaded.ownValue ?? <Prescription>[])
        _UploadEntry(p),
      for (final EyeRecord r in records.ownValue ?? <EyeRecord>[])
        if (r.hasPrescription) _TypedEntry(r),
    ]..sort((_Entry a, _Entry b) => b.date.compareTo(a.date));
    final Set<RxSource> present = <RxSource>{
      for (final _Entry e in entries) e.source,
    };
    final RxSource? filter = present.contains(_filter) ? _filter : null;
    // Asked again after a photo was sent: "none yet" is the old answer.
    final bool firstLoad = all.any(
      (AsyncValue<Object> a) =>
          a.isLoading && (a.ownValue == null || entries.isEmpty),
    );
    final List<_Entry> shown = filter == null
        ? entries
        : entries.where((_Entry e) => e.source == filter).toList();
    final List<String> failed = <String>[
      if (issued.hasError && !issued.isLoading) 'issued',
      if (uploaded.hasError && !uploaded.isLoading) 'uploaded',
      if (records.hasError && !records.isLoading) 'typed-in',
    ];

    final Widget body;
    if (firstLoad) {
      body = const ClinicalListSkeleton(
        cardHeight: 196,
        label: 'Loading your prescriptions',
      );
    } else if (failed.length == all.length) {
      body = AppErrorView(error: uploaded.error!, onRetry: _retryAll);
    } else if (entries.isEmpty && pending.isEmpty && failed.isEmpty) {
      body = RefreshIndicator(
        onRefresh: _refresh,
        child: RefreshableEmpty(
          child: AnimatedEmptyState(
            art: EmptyArt.prescriptions,
            title: 'No prescriptions yet',
            message:
                'Photograph the prescription your optician gave you and we '
                'will keep it on file, ready whenever you order lenses.',
            action: FilledButton.icon(
              onPressed: () => context.push(Routes.prescriptionUpload),
              icon: const Icon(AppIcons.camera, size: 18),
              label: const Text('Send a prescription'),
            ),
          ),
        ),
      );
    } else {
      body = RefreshIndicator(
        onRefresh: _refresh,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            AppSpacing.sm,
            AppSpacing.md,
            AppSpacing.lg,
          ),
          children: <Widget>[
            if (failed.isNotEmpty) ...<Widget>[
              InlineNotice(
                message:
                    'We could not load your ${failed.join(' and ')} '
                    'prescriptions just now.',
                action: TextButton.icon(
                  onPressed: _retryAll,
                  icon: const Icon(AppIcons.refresh, size: 16),
                  label: const Text('Try again'),
                ),
              ),
              const SizedBox(height: AppSpacing.md),
            ],
            for (final OutboxItem item in pending)
              Padding(
                padding: const EdgeInsets.only(bottom: AppSpacing.md),
                child: _OutboxCard(
                  key: ValueKey<String>('outbox-${item.job.id}'),
                  item: item,
                ),
              ),
            if (present.length > 1) ...<Widget>[
              _SourceFilter(
                present: present,
                selected: filter,
                onSelected: (RxSource? s) => setState(() => _filter = s),
              ),
              const SizedBox(height: AppSpacing.md),
            ],
            for (int i = 0; i < shown.length; i++)
              Padding(
                padding: const EdgeInsets.only(bottom: AppSpacing.md),
                child: FadeSlideIn(
                  key: ValueKey<String>(shown[i].key),
                  index: i,
                  child: shown[i].build(context),
                ),
              ),
          ],
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.care),
        title: const Text('My prescriptions'),
      ),
      bottomNavigationBar: entries.isEmpty && pending.isEmpty
          ? null
          : StickyActionBar(
              primary: FilledButton.icon(
                onPressed: () => context.push(Routes.prescriptionUpload),
                icon: const Icon(AppIcons.camera, size: 18),
                label: const Text('Send a prescription'),
              ),
            ),
      body: body,
    );
  }
}

// ─── Entries ─────────────────────────────────────────────────────────────────

sealed class _Entry {
  const _Entry();

  DateTime get date;
  RxSource get source;
  String get key;
  Widget build(BuildContext context);
}

class _IssuedEntry extends _Entry {
  const _IssuedEntry(this.rx);

  final IssuedPrescription rx;

  @override
  DateTime get date => rx.signedAt;
  @override
  RxSource get source => RxSource.issued;
  @override
  String get key => 'issued-${rx.id}';
  @override
  Widget build(BuildContext context) => IssuedPrescriptionCard(rx: rx);
}

class _UploadEntry extends _Entry {
  const _UploadEntry(this.prescription);

  final Prescription prescription;

  @override
  DateTime get date => prescription.createdAt;
  @override
  RxSource get source =>
      prescription.hasFile ? RxSource.uploaded : RxSource.typedIn;
  @override
  String get key => 'upload-${prescription.id}';
  @override
  Widget build(BuildContext context) =>
      _UploadedCard(prescription: prescription, source: source);
}

class _TypedEntry extends _Entry {
  const _TypedEntry(this.record);

  final EyeRecord record;

  @override
  DateTime get date => record.createdAt;
  @override
  RxSource get source => RxSource.typedIn;
  @override
  String get key => 'record-${record.id}';
  @override
  Widget build(BuildContext context) => _TypedCard(record: record);
}

// ─── Cards ───────────────────────────────────────────────────────────────────

class _UploadedCard extends StatelessWidget {
  const _UploadedCard({required this.prescription, required this.source});

  final Prescription prescription;
  final RxSource source;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final bool processed = prescription.status == PrescriptionStatus.processed;

    return ClinicalCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          RxCardHeader(
            source: source,
            title: prescription.hasFile
                ? (prescription.isPdf
                      ? 'PDF prescription'
                      : 'Photo of a '
                            'prescription')
                : 'Prescription on file',
            subtitle: 'Sent ${formatShortDate(prescription.createdAt)}',
            status: StatusPill(
              label: prescription.status.label,
              tone: processed ? StatusTone.positive : StatusTone.progress,
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          if (prescription.hasMeasurements) ...<Widget>[
            MeasurementTable(
              columns: const <String>['SPH', 'CYL', 'AXIS'],
              rightEye: <String>[
                formatSigned(prescription.sphereOd),
                formatSigned(prescription.cylOd),
                formatPlain(prescription.axisOd),
              ],
              leftEye: <String>[
                formatSigned(prescription.sphereOs),
                formatSigned(prescription.cylOs),
                formatPlain(prescription.axisOs),
              ],
            ),
            if (prescription.pd != null) ...<Widget>[
              const SizedBox(height: AppSpacing.sm),
              Text(
                'PD ${formatPlain(prescription.pd, decimals: 1)} mm',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ],
          ] else
            Text(
              processed
                  ? 'An optician has read this.'
                  : 'With our opticians. We will add the measurements once '
                        'it has been checked.',
              style: theme.textTheme.bodySmall,
            ),
          if (prescription.hasFile) ...<Widget>[
            const SizedBox(height: AppSpacing.sm),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: () => openPrescriptionViewer(context, prescription),
                icon: Icon(
                  prescription.isPdf
                      ? PhosphorIconsLight.filePdf
                      : PhosphorIconsLight.image,
                  size: 18,
                ),
                label: const Text('View file'),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _TypedCard extends StatelessWidget {
  const _TypedCard({required this.record});

  final EyeRecord record;

  @override
  Widget build(BuildContext context) {
    return ClinicalCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          RxCardHeader(
            source: RxSource.typedIn,
            title: 'From your eye-health form',
            subtitle: 'Sent ${formatShortDate(record.createdAt)}',
            status: StatusPill(
              label: record.status.label,
              tone: record.status == EyeRecordStatus.reviewed
                  ? StatusTone.positive
                  : StatusTone.progress,
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          MeasurementTable(
            columns: const <String>['SPH', 'CYL', 'AXIS', 'ADD', 'PD'],
            rightEye: <String>[
              formatSigned(record.rightEye.sphere),
              formatSigned(record.rightEye.cylinder),
              formatPlain(record.rightEye.axis),
              formatSigned(record.rightEye.add),
              formatPlain(record.rightEye.pd, decimals: 1),
            ],
            leftEye: <String>[
              formatSigned(record.leftEye.sphere),
              formatSigned(record.leftEye.cylinder),
              formatPlain(record.leftEye.axis),
              formatSigned(record.leftEye.add),
              formatPlain(record.leftEye.pd, decimals: 1),
            ],
          ),
        ],
      ),
    );
  }
}

// ─── Filter ──────────────────────────────────────────────────────────────────

/// "All" plus one pill per source actually on file. Only shown when there is
/// more than one source to tell apart.
class _SourceFilter extends StatelessWidget {
  const _SourceFilter({
    required this.present,
    required this.selected,
    required this.onSelected,
  });

  final Set<RxSource> present;
  final RxSource? selected;
  final ValueChanged<RxSource?> onSelected;

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: <Widget>[
          _Pill(
            label: 'All',
            selected: selected == null,
            onTap: () => onSelected(null),
          ),
          for (final RxSource source in RxSource.values)
            if (present.contains(source))
              _Pill(
                label: source.label,
                selected: selected == source,
                onTap: () => onSelected(source),
              ),
        ],
      ),
    );
  }
}

class _Pill extends StatelessWidget {
  const _Pill({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    return Padding(
      padding: const EdgeInsets.only(right: AppSpacing.sm),
      child: Semantics(
        button: true,
        selected: selected,
        child: PressScale(
          child: InkWell(
            onTap: onTap,
            borderRadius: BorderRadius.circular(AppRadius.pill),
            child: AnimatedContainer(
              duration: MediaQuery.disableAnimationsOf(context)
                  ? Duration.zero
                  : AppMotion.fast,
              curve: AppMotion.enter,
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.md,
                vertical: AppSpacing.sm,
              ),
              decoration: BoxDecoration(
                color: selected ? scheme.primary : scheme.surface,
                borderRadius: BorderRadius.circular(AppRadius.pill),
                border: Border.all(
                  color: selected ? scheme.primary : theme.dividerColor,
                ),
              ),
              child: Text(
                label,
                style: theme.textTheme.labelLarge?.copyWith(
                  color: selected ? scheme.onPrimary : scheme.onSurface,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A prescription still on its way up: sending, waiting for a connection, or
/// refused (with Retry and Remove).
class _OutboxCard extends ConsumerWidget {
  const _OutboxCard({super.key, required this.item});

  final OutboxItem item;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final PrescriptionOutboxController outbox = ref.read(
      prescriptionOutboxProvider.notifier,
    );
    final bool failed = item.status == OutboxStatus.failed;
    final String kind = item.job.mime.isImage ? 'Photo' : 'PDF';
    final String status = switch (item.status) {
      OutboxStatus.sending =>
        item.progress == null
            ? 'Sending…'
            : 'Sending… ${(item.progress! * 100).round()}%',
      OutboxStatus.waiting => 'Queued to send',
      OutboxStatus.retrying =>
        item.message ?? 'Waiting for a connection. It will send by itself.',
      OutboxStatus.failed => item.message ?? 'This file could not be sent.',
    };

    return ClinicalCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(
                failed ? AppIcons.warning : PhosphorIconsLight.cloudArrowUp,
                size: 22,
                color: failed
                    ? theme.colorScheme.error
                    : theme.colorScheme.primary,
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Text(
                  failed ? '$kind not sent' : '$kind on its way',
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            status,
            style: theme.textTheme.bodySmall?.copyWith(
              color: failed
                  ? theme.colorScheme.error
                  : theme.colorScheme.onSurfaceVariant,
            ),
          ),
          if (item.status == OutboxStatus.sending) ...<Widget>[
            const SizedBox(height: AppSpacing.sm),
            ClipRRect(
              borderRadius: BorderRadius.circular(999),
              child: LinearProgressIndicator(
                value: item.progress,
                minHeight: 4,
                backgroundColor: theme.dividerColor,
              ),
            ),
          ],
          if (item.status != OutboxStatus.sending) ...<Widget>[
            const SizedBox(height: AppSpacing.xs),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                TextButton(
                  onPressed: () => outbox.remove(item.job.id),
                  child: const Text('Remove'),
                ),
                if (item.status != OutboxStatus.waiting)
                  TextButton.icon(
                    onPressed: () => outbox.retry(item.job.id),
                    icon: const Icon(AppIcons.refresh, size: 16),
                    label: const Text('Try now'),
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
