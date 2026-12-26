import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../data/scan_picker.dart';
import '../domain/clinical_json.dart' show parseDecimalCell, parseIntCell;
import '../domain/prescription.dart';
import '../domain/scan_file.dart';
import '../state/prescription_outbox.dart';
import '../state/prescriptions_providers.dart';
import '../../support/open_route.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import 'widgets/clinical_chrome.dart';
import 'widgets/health_consent_gate.dart';

/// Capture or choose a prescription, confirm it, then upload it.
///
/// The confirm step is not ceremony. A photograph of a prescription is useless
/// if it is blurred, cropped or upside down, and the customer is the only one
/// who can tell before it goes — the optician finds out days later, when the
/// order is already waiting on it. So the first frame is never uploaded
/// blindly: it is shown back, full size and zoomable, with Retake sitting
/// beside Send.
class PrescriptionUploadScreen extends ConsumerStatefulWidget {
  const PrescriptionUploadScreen({super.key});

  @override
  ConsumerState<PrescriptionUploadScreen> createState() =>
      _PrescriptionUploadScreenState();
}

class _PrescriptionUploadScreenState
    extends ConsumerState<PrescriptionUploadScreen> {
  /// The phone's own permission question only makes the app inactive. Really
  /// leaving it (for Settings) also hides it, and only that counts here.
  bool _wasHidden = false;

  late final AppLifecycleListener _lifecycle = AppLifecycleListener(
    onHide: () => _wasHidden = true,
    onResume: () {
      if (!_wasHidden) return;
      _wasHidden = false;
      ref.read(prescriptionUploadControllerProvider.notifier).clearBlock();
    },
  );

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    _lifecycle;
    // The controller outlives this screen (so an upload survives navigating
    // away), which means arriving here fresh must clear whatever the last
    // visit left behind.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        ref.read(prescriptionUploadControllerProvider.notifier).reset();
      }
    });
  }

  void _close() {
    if (context.canPop()) {
      context.pop();
    } else if (!returnFromDetour(GoRouter.of(context))) {
      // Reached by deep link with nothing behind it. `go` rather than `pop`
      // so the back affordance always leads somewhere.
      context.go(Routes.prescriptions);
    }
  }

  @override
  Widget build(BuildContext context) {
    final PrescriptionUploadState state = ref.watch(
      prescriptionUploadControllerProvider,
    );

    return PopScope(
      // An upload in flight is not cancellable from here — it lives in the
      // controller and continues regardless — but leaving mid-upload looks
      // like cancelling, so confirm the intent rather than let it surprise.
      //
      // With nothing under it (opened by link), system back would close the
      // app, so it goes through [_close] instead.
      canPop:
          state.phase != UploadPhase.uploading &&
          (GoRouter.maybeOf(context)?.canPop() ?? true),
      onPopInvokedWithResult: (bool didPop, Object? _) async {
        if (didPop) return;
        if (state.phase != UploadPhase.uploading) {
          _close();
          return;
        }
        final bool leave = await _confirmLeave(context) ?? false;
        if (leave && context.mounted) _close();
      },
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Add a prescription'),
          leading: IconButton(
            tooltip: 'Close',
            icon: const Icon(AppIcons.close),
            onPressed: state.phase == UploadPhase.uploading
                ? () async {
                    final bool leave = await _confirmLeave(context) ?? false;
                    if (leave && context.mounted) _close();
                  }
                : _close,
          ),
        ),
        body: SafeArea(
          child: switch (state.phase) {
            UploadPhase.idle ||
            UploadPhase.picking => _SourceStep(state: state),
            UploadPhase.confirming ||
            UploadPhase.uploading => _ConfirmStep(state: state, onDone: _close),
            UploadPhase.done => _DoneStep(state: state, onClose: _close),
          },
        ),
      ),
    );
  }

  Future<bool?> _confirmLeave(BuildContext context) => showDialog<bool>(
    context: context,
    builder: (BuildContext context) => AlertDialog(
      title: const Text('Leave while uploading?'),
      content: const Text(
        'The upload will keep going in the background. You can check your '
        'prescriptions in a moment to see it arrive.',
      ),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(context).pop(false),
          child: const Text('Stay'),
        ),
        FilledButton(
          onPressed: () => Navigator.of(context).pop(true),
          child: const Text('Leave'),
        ),
      ],
    ),
  );
}

// ─── Step 1: where does the file come from ───────────────────────────────────

class _SourceStep extends ConsumerWidget {
  const _SourceStep({required this.state});

  final PrescriptionUploadState state;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final PrescriptionUploadController controller = ref.read(
      prescriptionUploadControllerProvider.notifier,
    );
    final bool busy = state.phase == UploadPhase.picking;

    // Camera is offered unless it is the thing that was refused. Gallery is
    // always offered — it is the fallback, and it stays on screen even after a
    // camera refusal precisely so the customer is never stuck.
    final bool cameraBlocked =
        state.block == PermissionBlock.camera ||
        state.block == PermissionBlock.both;
    final bool galleryBlocked =
        state.block == PermissionBlock.gallery ||
        state.block == PermissionBlock.both;

    return ListView(
      padding: const EdgeInsets.all(AppSpacing.md),
      children: <Widget>[
        FadeSlideIn(
          child: Text(
            'Send us your prescription',
            style: theme.textTheme.headlineSmall?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        FadeSlideIn(
          index: 1,
          child: Text(
            'We will check it and add the measurements to your file, ready '
            'for when you choose lenses.',
            style: theme.textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        const FadeSlideIn(index: 2, child: _PhotoTips()),
        const SizedBox(height: AppSpacing.lg),

        if (state.error != null) ...<Widget>[
          InlineNotice(
            message: state.error!,
            icon: AppIcons.warning,
            tone: StatusTone.warning,
          ),
          const SizedBox(height: AppSpacing.md),
        ],

        if (state.block != PermissionBlock.none) ...<Widget>[
          _PermissionHelp(block: state.block),
          const SizedBox(height: AppSpacing.md),
        ],

        FadeSlideIn(
          index: 3,
          child: _SourceCard(
            icon: PhosphorIconsLight.camera,
            title: 'Take a photo',
            subtitle: cameraBlocked
                ? 'Camera access is off for OPTEX'
                : 'Use the camera now. Best for a paper prescription.',
            enabled: !busy && !cameraBlocked,
            emphasised: true,
            onTap: controller.pickFromCamera,
          ),
        ),
        const SizedBox(height: AppSpacing.sm + AppSpacing.xs),
        FadeSlideIn(
          index: 4,
          child: IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Expanded(
                  child: _SourceCard(
                    icon: PhosphorIconsLight.images,
                    title: 'From photos',
                    subtitle: galleryBlocked
                        ? 'Photo access is off'
                        : 'A photo or scan you have',
                    enabled: !busy && !galleryBlocked,
                    onTap: controller.pickFromGallery,
                  ),
                ),
                const SizedBox(width: AppSpacing.sm + AppSpacing.xs),
                Expanded(
                  child: _SourceCard(
                    icon: PhosphorIconsLight.filePdf,
                    title: 'From files',
                    subtitle: 'PDF, JPG or PNG',
                    enabled: !busy,
                    onTap: controller.pickFromFiles,
                  ),
                ),
              ],
            ),
          ),
        ),

        if (busy) ...<Widget>[
          const SizedBox(height: AppSpacing.lg),
          const Center(child: CircularProgressIndicator(strokeWidth: 2.5)),
        ],

        const SizedBox(height: AppSpacing.lg),
        const _PrivacyNote(),
      ],
    );
  }
}

/// Three quick tips for a photo the optician can actually read.
class _PhotoTips extends StatelessWidget {
  const _PhotoTips();

  static const List<(IconData, String)> _tips = <(IconData, String)>[
    (PhosphorIconsLight.frameCorners, 'Whole card in frame'),
    (PhosphorIconsLight.sun, 'Good light'),
    (PhosphorIconsLight.handPalm, 'Flat and still'),
  ];

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    // Equal heights, so a tip that wraps does not leave its neighbours short.
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          for (int i = 0; i < _tips.length; i++) ...<Widget>[
            if (i > 0) const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpacing.xs,
                  vertical: AppSpacing.sm,
                ),
                decoration: BoxDecoration(
                  color: theme.colorScheme.primary.withValues(alpha: 0.05),
                  borderRadius: BorderRadius.circular(AppRadius.md),
                ),
                child: Column(
                  children: <Widget>[
                    Icon(
                      _tips[i].$1,
                      size: 20,
                      color: theme.colorScheme.primary,
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      _tips[i].$2,
                      textAlign: TextAlign.center,
                      style: theme.textTheme.labelSmall?.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// The never-a-dead-end state.
///
/// Both sources refused is the only combination with genuinely no path
/// forward inside the app, so that is the case that gets the route out to
/// Settings: a real "Open settings" button on both platforms
/// (`permission_handler`). If the OS refuses to open it, the customer gets
/// exact written directions instead — still a way through.
class _PermissionHelp extends StatelessWidget {
  const _PermissionHelp({required this.block});

  final PermissionBlock block;

  String get _what => switch (block) {
    PermissionBlock.camera => 'the camera',
    PermissionBlock.gallery => 'your photos',
    PermissionBlock.both => 'the camera and your photos',
    PermissionBlock.none => '',
  };

  @override
  Widget build(BuildContext context) {
    final bool fatal = block == PermissionBlock.both;
    return InlineNotice(
      tone: fatal ? StatusTone.warning : StatusTone.muted,
      icon: PhosphorIconsLight.lock,
      message: fatal
          ? 'OPTEX cannot reach $_what. You can still choose "From files" '
                'below, or turn them on in Settings.'
          : 'OPTEX cannot reach $_what. You can still use the other option '
                'below, or turn it on in Settings.',
      action: const _OpenSettingsButton(),
    );
  }
}

class _OpenSettingsButton extends StatefulWidget {
  const _OpenSettingsButton();

  @override
  State<_OpenSettingsButton> createState() => _OpenSettingsButtonState();
}

class _OpenSettingsButtonState extends State<_OpenSettingsButton> {
  /// Set when the settings page could not be opened. Written directions
  /// replace the button rather than sitting underneath a button that does
  /// nothing.
  bool _showManualSteps = false;

  Future<void> _open() async {
    final bool ok = await openAppSettingsPage();
    if (!ok && mounted) setState(() => _showManualSteps = true);
  }

  @override
  Widget build(BuildContext context) {
    if (_showManualSteps) {
      return Text(
        Platform.isAndroid
            ? 'Open Settings › Apps › OPTEX › Permissions, then allow Camera '
                  'or Photos.'
            : 'Open your phone Settings, find OPTEX, and allow Camera or Photos.',
        style: Theme.of(context).textTheme.labelMedium
            ?.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant),
      );
    }
    return OutlinedButton.icon(
      onPressed: _open,
      icon: const Icon(AppIcons.settings, size: 18),
      label: const Text('Open settings'),
    );
  }
}

/// A card for one way to attach a file. The camera card is the emphasised,
/// full-width one; photos and files sit side by side beneath it.
class _SourceCard extends StatelessWidget {
  const _SourceCard({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.enabled,
    required this.onTap,
    this.emphasised = false,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final bool enabled;
  final bool emphasised;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    final Widget iconTile = Container(
      width: emphasised ? 56 : 44,
      height: emphasised ? 56 : 44,
      decoration: BoxDecoration(
        color: emphasised
            ? scheme.onPrimary.withValues(alpha: 0.16)
            : scheme.primary.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(AppRadius.md),
      ),
      child: Icon(
        icon,
        size: emphasised ? 30 : 24,
        color: emphasised ? scheme.onPrimary : scheme.primary,
      ),
    );
    final TextStyle? titleStyle = theme.textTheme.titleMedium?.copyWith(
      fontWeight: FontWeight.w700,
      color: emphasised ? scheme.onPrimary : null,
    );
    final TextStyle? subtitleStyle = theme.textTheme.bodySmall?.copyWith(
      color: emphasised
          ? scheme.onPrimary.withValues(alpha: 0.85)
          : scheme.onSurfaceVariant,
    );

    final Widget content = emphasised
        ? Row(
            children: <Widget>[
              iconTile,
              const SizedBox(width: AppSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(title, style: titleStyle),
                    const SizedBox(height: 2),
                    Text(subtitle, style: subtitleStyle),
                  ],
                ),
              ),
              Icon(AppIcons.chevronRight, size: 18, color: scheme.onPrimary),
            ],
          )
        : Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              iconTile,
              const SizedBox(height: AppSpacing.md),
              Text(title, style: titleStyle),
              const SizedBox(height: 2),
              Text(subtitle, style: subtitleStyle),
            ],
          );

    return Semantics(
      button: true,
      enabled: enabled,
      child: AnimatedOpacity(
        opacity: enabled ? 1 : 0.45,
        duration: MediaQuery.disableAnimationsOf(context)
            ? Duration.zero
            : AppMotion.fast,
        child: PressScale(
          child: Material(
            color: emphasised ? scheme.primary : scheme.surface,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(AppRadius.lg),
              side: emphasised
                  ? BorderSide.none
                  : BorderSide(color: theme.dividerColor),
            ),
            clipBehavior: Clip.antiAlias,
            child: ButtonInk(
              onTap: enabled ? onTap : null,
              child: Padding(
                padding: const EdgeInsets.all(AppSpacing.md),
                child: content,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _PrivacyNote extends StatelessWidget {
  const _PrivacyNote();

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        FirstLineIcon(
          AppIcons.shield,
          size: 16,
          style: theme.textTheme.labelMedium,
          color: theme.colorScheme.onSurfaceVariant,
        ),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          child: Text(
            'Prescriptions are stored privately and only your optician can '
            'open them. Photos are shrunk before sending to save your data.',
            style: theme.textTheme.labelMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ),
      ],
    );
  }
}

// ─── Step 2: look at it, then send it ────────────────────────────────────────

class _ConfirmStep extends ConsumerStatefulWidget {
  const _ConfirmStep({required this.state, required this.onDone});

  final PrescriptionUploadState state;
  final VoidCallback onDone;

  @override
  ConsumerState<_ConfirmStep> createState() => _ConfirmStepState();
}

class _ConfirmStepState extends ConsumerState<_ConfirmStep> {
  /// Covers the consent check, which asks the server before sending starts.
  bool _sending = false;

  Future<void> _send() async {
    if (_sending) return;
    setState(() => _sending = true);
    try {
      // Health-data consent, once per consent version.
      if (!await ensureHealthConsent(context, ref)) return;
      if (!mounted) return;
      await ref.read(prescriptionUploadControllerProvider.notifier).upload();
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final PrescriptionUploadState state = widget.state;
    final ThemeData theme = Theme.of(context);
    final PrescriptionUploadController controller = ref.read(
      prescriptionUploadControllerProvider.notifier,
    );
    final ScanFile? scan = state.scan;
    if (scan == null) return const SizedBox.shrink();

    final bool uploading = _sending || state.phase == UploadPhase.uploading;

    return Column(
      children: <Widget>[
        Expanded(
          child: FormListView(
            padding: const EdgeInsets.all(AppSpacing.md),
            children: <Widget>[
              Text(
                scan.fromCamera ? 'Can you read it?' : 'Is this the right one?',
                style: theme.textTheme.titleLarge?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: AppSpacing.xs),
              Text(
                'Pinch to zoom in and check the numbers are sharp before you '
                'send it.',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              _ScanPreview(scan: scan),
              const SizedBox(height: AppSpacing.sm),
              Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      '${scan.mime.extension.toUpperCase()} · '
                      '${scan.readableSize}'
                      '${scan.edited ? ' · edited' : ''}',
                      style: theme.textTheme.labelMedium?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ),
                  // Crop away the table it was photographed on, or turn a
                  // sideways shot upright, before it goes to the optician.
                  if (scan.mime.isImage)
                    TextButton.icon(
                      onPressed: uploading ? null : controller.crop,
                      icon: const Icon(PhosphorIconsLight.crop, size: 18),
                      label: const Text('Crop / rotate'),
                    ),
                ],
              ),
              const SizedBox(height: AppSpacing.md),
              if (state.error != null) ...<Widget>[
                InlineNotice(message: state.error!, icon: AppIcons.warning),
                const SizedBox(height: AppSpacing.md),
              ],
              _MeasurementsPanel(
                enabled: !uploading,
                value: state.measurements,
                onChanged: controller.setMeasurements,
              ),
            ],
          ),
        ),
        _ConfirmBar(
          state: state,
          onRetake: uploading ? null : () => unawaited(controller.retake()),
          // No navigation on success: the controller moves the phase to `done`
          // and this screen swaps to the confirmation. "It worked" should be
          // seen, not inferred from a screen vanishing.
          onSend: uploading ? null : () => unawaited(_send()),
        ),
      ],
    );
  }
}

class _ScanPreview extends StatelessWidget {
  const _ScanPreview({required this.scan});

  final ScanFile scan;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return ClipRRect(
      borderRadius: BorderRadius.circular(12),
      child: Container(
        color: theme.colorScheme.surfaceContainerHighest,
        constraints: const BoxConstraints(maxHeight: 420),
        width: double.infinity,
        child: scan.mime.isImage
            ? InteractiveViewer(
                maxScale: 5,
                child: Image.file(scan.file, fit: BoxFit.contain),
              )
            : Padding(
                padding: const EdgeInsets.all(AppSpacing.xl),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Icon(
                      PhosphorIconsLight.filePdf,
                      size: 48,
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      'PDF ready to send',
                      style: theme.textTheme.bodyMedium,
                    ),
                  ],
                ),
              ),
      ),
    );
  }
}

class _ConfirmBar extends StatelessWidget {
  const _ConfirmBar({required this.state, this.onRetake, this.onSend});

  final PrescriptionUploadState state;
  final VoidCallback? onRetake;
  final VoidCallback? onSend;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final bool uploading = state.phase == UploadPhase.uploading;
    final double? progress = state.progress;

    return Material(
      elevation: 8,
      color: theme.scaffoldBackgroundColor,
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.md),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            if (uploading) ...<Widget>[
              ClipRRect(
                borderRadius: BorderRadius.circular(999),
                child: LinearProgressIndicator(
                  // Null while the total is unknown, which renders the
                  // indeterminate bar instead of a stuck-at-zero one.
                  value: progress,
                  minHeight: 6,
                  backgroundColor: theme.dividerColor,
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              Text(
                progress == null
                    ? 'Sending…'
                    : 'Sending… ${(progress * 100).round()}%'
                          '  ·  ${_kb(state.sent)} of ${_kb(state.total)}',
                style: theme.textTheme.labelMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: AppSpacing.md),
            ],
            Row(
              children: <Widget>[
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: onRetake,
                    icon: Icon(
                      state.scan?.fromCamera ?? false
                          ? AppIcons.refresh
                          : state.scan?.fromFiles ?? false
                          ? PhosphorIconsLight.folderOpen
                          : PhosphorIconsLight.images,
                      size: 18,
                    ),
                    label: Text(
                      state.scan?.fromCamera ?? false
                          ? 'Retake'
                          : 'Choose another',
                    ),
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: FilledButton.icon(
                    onPressed: onSend,
                    icon: const Icon(
                      PhosphorIconsLight.paperPlaneTilt,
                      size: 18,
                    ),
                    label: Text(uploading ? 'Sending' : 'Send'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  static String _kb(int bytes) => bytes < 1024
      ? '$bytes B'
      : bytes < 1024 * 1024
      ? '${(bytes / 1024).toStringAsFixed(0)} KB'
      : '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
}

// ─── Optional measurements ───────────────────────────────────────────────────

/// The optional SPH/CYL/AXIS/PD fields `UploadPrescriptionDto` accepts.
///
/// Collapsed by default. Most customers photograph the card and stop there,
/// which is a complete and valid upload — the optician transcribes it during
/// review. Putting seven numeric fields in front of everyone to serve the few
/// who want to type them would cost far more uploads than it gains.
class _MeasurementsPanel extends StatefulWidget {
  const _MeasurementsPanel({
    required this.enabled,
    required this.value,
    required this.onChanged,
  });

  final bool enabled;
  final PrescriptionMeasurements value;
  final void Function(PrescriptionMeasurements value, {bool ok}) onChanged;

  @override
  State<_MeasurementsPanel> createState() => _MeasurementsPanelState();
}

class _MeasurementsPanelState extends State<_MeasurementsPanel> {
  // Filled from what was typed before a retake. The numbers are kept and sent
  // with the new photo, so they have to be on screen.
  late final Map<String, TextEditingController> _fields =
      <String, TextEditingController>{
        for (final MapEntry<String, num?> e in <String, num?>{
          'sphere_od': widget.value.sphereOd,
          'sphere_os': widget.value.sphereOs,
          'cyl_od': widget.value.cylOd,
          'cyl_os': widget.value.cylOs,
          'axis_od': widget.value.axisOd,
          'axis_os': widget.value.axisOs,
          'pd': widget.value.pd,
        }.entries)
          e.key: TextEditingController(text: _text(e.value)),
      };

  static String _text(num? v) => switch (v) {
    null => '',
    final int whole => '$whole',
    _ => v.toStringAsFixed(v == v.roundToDouble() ? 0 : 2),
  };

  @override
  void dispose() {
    for (final TextEditingController controller in _fields.values) {
      controller.dispose();
    }
    super.dispose();
  }

  /// The limits the API checks (`UploadPrescriptionDto`).
  static ({int min, int max}) _limits(String key) => switch (key) {
    'axis_od' || 'axis_os' => (min: 0, max: 180),
    'pd' => (min: 0, max: 120),
    _ => (min: -30, max: 30),
  };

  num? _value(String key) => key.startsWith('axis')
      ? parseIntCell(_fields[key]!.text).value
      : parseDecimalCell(_fields[key]!.text).value;

  /// What is wrong with a cell, or null. Short: three of them share a row.
  String? _problem(String key) {
    if (_fields[key]!.text.trim().isEmpty) return null;
    final num? value = _value(key);
    final ({int min, int max}) l = _limits(key);
    return value == null || value < l.min || value > l.max
        ? '${l.min} to ${l.max}'
        : null;
  }

  void _emit() {
    // The cells that are wrong are marked as they are typed.
    setState(() {});
    widget.onChanged(
      PrescriptionMeasurements(
        sphereOd: _value('sphere_od')?.toDouble(),
        sphereOs: _value('sphere_os')?.toDouble(),
        cylOd: _value('cyl_od')?.toDouble(),
        cylOs: _value('cyl_os')?.toDouble(),
        axisOd: _value('axis_od')?.toInt(),
        axisOs: _value('axis_os')?.toInt(),
        pd: _value('pd')?.toDouble(),
      ),
      ok: _fields.keys.every((String key) => _problem(key) == null),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Card(
      child: ExpansionTile(
        initiallyExpanded: !widget.value.isEmpty,
        shape: const Border(),
        collapsedShape: const Border(),
        tilePadding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
        childrenPadding: const EdgeInsets.fromLTRB(
          AppSpacing.md,
          0,
          AppSpacing.md,
          AppSpacing.md,
        ),
        title: Text(
          'Type the numbers too (optional)',
          style: theme.textTheme.titleSmall?.copyWith(
            fontWeight: FontWeight.w700,
          ),
        ),
        subtitle: Text(
          'Speeds things up. Skip it and we will read them off the photo.',
          style: theme.textTheme.bodySmall?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          ),
        ),
        children: <Widget>[
          _EyeRow(
            label: 'Right (OD)',
            enabled: widget.enabled,
            sphere: _fields['sphere_od']!,
            cylinder: _fields['cyl_od']!,
            axis: _fields['axis_od']!,
            problems: (
              sphere: _problem('sphere_od'),
              cylinder: _problem('cyl_od'),
              axis: _problem('axis_od'),
            ),
            onChanged: _emit,
          ),
          const SizedBox(height: AppSpacing.sm),
          _EyeRow(
            label: 'Left (OS)',
            enabled: widget.enabled,
            sphere: _fields['sphere_os']!,
            cylinder: _fields['cyl_os']!,
            axis: _fields['axis_os']!,
            problems: (
              sphere: _problem('sphere_os'),
              cylinder: _problem('cyl_os'),
              axis: _problem('axis_os'),
            ),
            onChanged: _emit,
          ),
          const SizedBox(height: AppSpacing.md),
          SizedBox(
            width: 160,
            child: TextField(
              controller: _fields['pd'],
              enabled: widget.enabled,
              onChanged: (String _) => _emit(),
              keyboardType: const TextInputType.numberWithOptions(
                decimal: true,
              ),
              decoration: InputDecoration(
                labelText: 'PD (mm)',
                hintText: '62',
                isDense: true,
                errorText: _problem('pd'),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _EyeRow extends StatelessWidget {
  const _EyeRow({
    required this.label,
    required this.enabled,
    required this.sphere,
    required this.cylinder,
    required this.axis,
    required this.problems,
    required this.onChanged,
  });

  final String label;
  final bool enabled;
  final TextEditingController sphere;
  final TextEditingController cylinder;
  final TextEditingController axis;
  final ({String? sphere, String? cylinder, String? axis}) problems;
  final VoidCallback onChanged;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          label,
          style: Theme.of(context).textTheme.labelMedium
              ?.copyWith(fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: AppSpacing.xs),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Expanded(child: _cell(sphere, 'SPH', '-1.25', problems.sphere)),
            const SizedBox(width: AppSpacing.sm),
            Expanded(child: _cell(cylinder, 'CYL', '-0.50', problems.cylinder)),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: _cell(axis, 'AXIS', '180', problems.axis, decimal: false),
            ),
          ],
        ),
      ],
    );
  }

  Widget _cell(
    TextEditingController controller,
    String label,
    String hint,
    String? problem, {
    bool decimal = true,
  }) => TextField(
    controller: controller,
    enabled: enabled,
    onChanged: (String _) => onChanged(),
    keyboardType: TextInputType.numberWithOptions(
      decimal: decimal,
      // Sphere and cylinder are routinely negative; a keypad without a
      // minus makes them untypeable on iOS.
      signed: decimal,
    ),
    decoration: InputDecoration(
      labelText: label,
      hintText: hint,
      isDense: true,
      errorText: problem,
    ),
  );
}

// ─── Step 3: done ────────────────────────────────────────────────────────────

class _DoneStep extends ConsumerWidget {
  const _DoneStep({required this.state, required this.onClose});

  final PrescriptionUploadState state;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final OutboxState outbox = ref.watch(prescriptionOutboxProvider);
    final OutboxItem? item = outbox.find(state.queuedId);
    final bool received = item == null;

    final (IconData icon, String title, String body) = switch (item?.status) {
      null => (
        PhosphorIconsLight.checkCircle,
        'Prescription received',
        'One of our opticians will check it and add the measurements to '
            'your file. You will see it marked reviewed when they have.',
      ),
      OutboxStatus.failed => (
        AppIcons.warning,
        'We could not send it',
        item!.message ?? 'The file was refused. Try again or choose another.',
      ),
      OutboxStatus.retrying => (
        PhosphorIconsLight.cloudArrowUp,
        'Waiting to send',
        '${item!.message ?? 'It will send by itself.'} You can close this '
            'screen, or even the app: it goes as soon as you are back online.',
      ),
      OutboxStatus.waiting || OutboxStatus.sending => (
        PhosphorIconsLight.cloudArrowUp,
        'Sending your prescription',
        'You can close this screen and carry on. It keeps sending in the '
            'background and appears in your prescriptions when it arrives.',
      ),
    };

    return Padding(
      padding: const EdgeInsets.all(AppSpacing.lg),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Icon(
            icon,
            size: 64,
            color: item?.status == OutboxStatus.failed
                ? theme.colorScheme.error
                : theme.colorScheme.primary,
          ),
          const SizedBox(height: AppSpacing.md),
          Text(
            title,
            textAlign: TextAlign.center,
            style: theme.textTheme.titleLarge?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(
            body,
            textAlign: TextAlign.center,
            style: theme.textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          if (item != null &&
              (item.status == OutboxStatus.sending ||
                  item.status == OutboxStatus.waiting)) ...<Widget>[
            const SizedBox(height: AppSpacing.lg),
            ClipRRect(
              borderRadius: BorderRadius.circular(999),
              child: LinearProgressIndicator(
                value: item.progress,
                minHeight: 6,
                backgroundColor: theme.dividerColor,
              ),
            ),
          ],
          const SizedBox(height: AppSpacing.xl),
          if (item?.status == OutboxStatus.failed) ...<Widget>[
            FilledButton.icon(
              onPressed: () => ref
                  .read(prescriptionOutboxProvider.notifier)
                  .retry(item!.job.id),
              icon: const Icon(AppIcons.refresh, size: 18),
              label: const Text('Try again'),
            ),
            const SizedBox(height: AppSpacing.sm),
          ],
          if (received || item.status != OutboxStatus.failed)
            FilledButton(
              onPressed: onClose,
              child: const Text('Back to my prescriptions'),
            ),
          const SizedBox(height: AppSpacing.sm),
          OutlinedButton.icon(
            onPressed: () =>
                ref.read(prescriptionUploadControllerProvider.notifier).reset(),
            icon: const Icon(AppIcons.plus, size: 18),
            label: const Text('Add another'),
          ),
        ],
      ),
    );
  }
}
