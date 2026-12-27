import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/face_fit.dart';
import '../../domain/frame_placement.dart';
import '../../domain/head_pose.dart';
import '../../try_on_strings.dart';

const Color _on = AppColors.lightBackground;

/// The colour of a fit, dark enough for small white text.
Color fitColor(FitLevel level) => switch (level) {
  FitLevel.best || FitLevel.good => AppColors.success,
  FitLevel.tooWide || FitLevel.tooNarrow => Color.lerp(
    AppColors.brandRed,
    AppColors.darkBackground,
    0.2,
  )!,
};

/// One button on the [ToolRail].
class TryOnTool {
  const TryOnTool({
    required this.icon,
    required this.label,
    required this.onTap,
    this.active = false,
    this.busy = false,
  });

  final IconData icon;
  final String label;

  /// Gets the button's own place on screen (an iPad's share sheet points at
  /// it). Null: not possible right now.
  final void Function(Rect? origin)? onTap;
  final bool active;
  final bool busy;
}

/// The tools down the right edge of the live try-on. Scrolls when a short or
/// sideways phone has no room for all of them.
class ToolRail extends StatelessWidget {
  const ToolRail({super.key, required this.tools});

  final List<TryOnTool> tools;

  static const double width = 76;

  @override
  Widget build(BuildContext context) => Container(
    width: width,
    decoration: BoxDecoration(
      color: AppColors.darkBackground.withValues(alpha: 0.72),
      borderRadius: const BorderRadius.horizontal(
        left: Radius.circular(AppRadius.xl),
      ),
    ),
    clipBehavior: Clip.antiAlias,
    child: SingleChildScrollView(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[for (final TryOnTool t in tools) _ToolButton(t)],
      ),
    ),
  );
}

class _ToolButton extends StatelessWidget {
  const _ToolButton(this.tool);

  final TryOnTool tool;

  @override
  Widget build(BuildContext context) {
    final bool enabled = tool.onTap != null && !tool.busy;
    void tap() {
      final RenderBox? box = context.findRenderObject() as RenderBox?;
      tool.onTap!(
        box == null ? null : box.localToGlobal(Offset.zero) & box.size,
      );
    }

    return Semantics(
      button: true,
      enabled: enabled,
      selected: tool.active,
      label: tool.label,
      excludeSemantics: true,
      onTap: enabled ? tap : null,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: enabled ? tap : null,
        child: Container(
          width: ToolRail.width,
          constraints: const BoxConstraints(minHeight: 56),
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.xs,
            vertical: AppSpacing.xs + 2,
          ),
          decoration: BoxDecoration(
            color: _on.withValues(alpha: tool.active ? 0.16 : 0),
            border: Border(
              left: BorderSide(
                color: _on.withValues(alpha: tool.active ? 1 : 0),
                width: 3,
              ),
            ),
          ),
          child: Opacity(
            opacity: enabled || tool.busy ? 1 : 0.4,
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: <Widget>[
                SizedBox.square(
                  dimension: 24,
                  child: tool.busy
                      ? const Padding(
                          padding: EdgeInsets.all(3),
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: _on,
                          ),
                        )
                      : Icon(tool.icon, size: 24, color: _on),
                ),
                const SizedBox(height: 2),
                // The rail is narrow: shrink a word rather than break it.
                FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(
                    tool.label,
                    maxLines: 1,
                    style: Theme.of(context).textTheme.labelSmall
                        ?.copyWith(color: _on, fontWeight: FontWeight.w600),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// How the chosen frame fits, over the picture.
class FitChip extends StatelessWidget {
  const FitChip({super.key, required this.measured, required this.fit});

  /// Whether the face has been measured yet.
  final bool measured;

  /// Null when the shop does not list the frame's size.
  final FrameFit? fit;

  @override
  Widget build(BuildContext context) {
    final FrameFit? f = fit;
    final String text = !measured
        ? TryOnStrings.measuring
        : f == null
        ? TryOnStrings.sizeNotListed
        : '${TryOnStrings.fitLabel(f.level)} · ${f.percent}%';
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.sm + AppSpacing.xs,
          vertical: AppSpacing.xs + 2,
        ),
        decoration: BoxDecoration(
          color: AppColors.darkBackground.withValues(alpha: 0.72),
          borderRadius: BorderRadius.circular(AppRadius.pill),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            if (measured && f != null) ...<Widget>[
              Container(
                width: 10,
                height: 10,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: fitColor(f.level),
                  border: Border.all(color: _on, width: 1.5),
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
            ],
            Flexible(
              child: Text(
                text,
                style: Theme.of(context).textTheme.labelMedium
                    ?.copyWith(color: _on, fontWeight: FontWeight.w700),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// What the customer can set about the fit.
class FitSettings {
  const FitSettings({
    this.eyeDistanceMm = kEyeDistanceMm,
    this.scale = 1,
    this.drop = 0,
  });

  final double eyeDistanceMm;
  final double scale;

  /// Millimetres down the nose.
  final double drop;

  FitSettings copyWith({double? eyeDistanceMm, double? scale, double? drop}) =>
      FitSettings(
        eyeDistanceMm: eyeDistanceMm ?? this.eyeDistanceMm,
        scale: scale ?? this.scale,
        drop: drop ?? this.drop,
      );
}

const double kMinEyeDistanceMm = 48;
const double kMaxEyeDistanceMm = 76;

/// Pupil distance, height on the nose and size. The picture behind stays clear
/// and follows every change.
Future<void> showFitSheet(
  BuildContext context, {
  required FitSettings settings,
  required ValueChanged<FitSettings> onChanged,
}) => _sheet(context, _FitSheet(initial: settings, onChanged: onChanged));

Future<T?> _sheet<T>(BuildContext context, Widget child) =>
    showModalBottomSheet<T>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      barrierColor: Colors.transparent,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
      ),
      builder: (BuildContext context) => SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(
          AppSpacing.md,
          0,
          AppSpacing.md,
          AppSpacing.md + sheetBottomInset(context),
        ),
        child: child,
      ),
    );

class _FitSheet extends StatefulWidget {
  const _FitSheet({required this.initial, required this.onChanged});

  final FitSettings initial;
  final ValueChanged<FitSettings> onChanged;

  @override
  State<_FitSheet> createState() => _FitSheetState();
}

class _FitSheetState extends State<_FitSheet> {
  late FitSettings _now = widget.initial;

  void _set(FitSettings next) {
    setState(() => _now = next);
    widget.onChanged(next);
  }

  @override
  Widget build(BuildContext context) {
    final TextTheme text = Theme.of(context).textTheme;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(
              child: Text(
                TryOnStrings.myFitTitle,
                style: text.titleMedium?.copyWith(fontWeight: FontWeight.w700),
              ),
            ),
            TextButton(
              onPressed: () => _set(const FitSettings()),
              child: const Text(TryOnStrings.reset),
            ),
          ],
        ),
        _Adjust(
          label: TryOnStrings.pupilDistance,
          value: _now.eyeDistanceMm,
          shown: '${_now.eyeDistanceMm.round()} mm',
          min: kMinEyeDistanceMm,
          max: kMaxEyeDistanceMm,
          divisions: (kMaxEyeDistanceMm - kMinEyeDistanceMm).round(),
          onChanged: (double v) =>
              _set(_now.copyWith(eyeDistanceMm: v.roundToDouble())),
        ),
        Text(TryOnStrings.pupilHint, style: text.bodySmall),
        const SizedBox(height: AppSpacing.sm),
        _Adjust(
          label: TryOnStrings.noseHeight,
          value: _now.drop,
          shown: _now.drop.round() == 0
              ? TryOnStrings.normal
              : _now.drop > 0
              ? '${_now.drop.round()} mm lower'
              : '${-_now.drop.round()} mm higher',
          min: -6,
          max: 10,
          divisions: 16,
          onChanged: (double v) => _set(_now.copyWith(drop: v)),
        ),
        _Adjust(
          label: TryOnStrings.frameSize,
          value: _now.scale.clamp(kMinFrameScale, kMaxFrameScale),
          shown: (_now.scale * 100).round() == 100
              ? TryOnStrings.realSize
              : '${(_now.scale * 100).round()}%',
          min: kMinFrameScale,
          max: kMaxFrameScale,
          onChanged: (double v) => _set(_now.copyWith(scale: v)),
        ),
        const SizedBox(height: AppSpacing.xs),
        Text(TryOnStrings.disclaimer, style: text.bodySmall),
      ],
    );
  }
}

class _Adjust extends StatelessWidget {
  const _Adjust({
    required this.label,
    required this.value,
    required this.shown,
    required this.min,
    required this.max,
    required this.onChanged,
    this.divisions,
  });

  final String label;
  final double value;
  final String shown;
  final double min;
  final double max;
  final int? divisions;
  final ValueChanged<double> onChanged;

  @override
  Widget build(BuildContext context) {
    final TextTheme text = Theme.of(context).textTheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(child: Text(label, style: text.bodyMedium)),
            Text(
              shown,
              style: text.bodyMedium?.copyWith(fontWeight: FontWeight.w700),
            ),
          ],
        ),
        Slider(
          value: value,
          min: min,
          max: max,
          divisions: divisions,
          semanticFormatterCallback: (_) => '$label $shown',
          onChanged: onChanged,
        ),
      ],
    );
  }
}

enum FaceShapeAction { recommend, again }

/// The face's shape and width, or how to stand for it to be measured.
Future<FaceShapeAction?> showFaceShapeSheet(
  BuildContext context, {
  required FaceMeasure? face,
  required double eyeDistanceMm,
}) => _sheet<FaceShapeAction>(
  context,
  Builder(
    builder: (BuildContext context) {
      final TextTheme text = Theme.of(context).textTheme;
      return Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            face == null
                ? TryOnStrings.faceNotMeasured
                : TryOnStrings.faceLooks(face.shape.label),
            style: text.titleLarge?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: AppSpacing.sm),
          if (face == null)
            for (final String tip in TryOnStrings.faceTips)
              Padding(
                padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    const Icon(PhosphorIconsLight.checkCircle, size: 20),
                    const SizedBox(width: AppSpacing.sm),
                    Expanded(child: Text(tip, style: text.bodyMedium)),
                  ],
                ),
              )
          else
            Text(
              TryOnStrings.faceDetail(
                face.widthMm(eyeDistanceMm).round(),
                face.shape.suits,
              ),
              style: text.bodyMedium?.copyWith(height: 1.5),
            ),
          const SizedBox(height: AppSpacing.md),
          if (face != null) ...<Widget>[
            FilledButton(
              onPressed: () =>
                  Navigator.of(context).pop(FaceShapeAction.recommend),
              child: const Text(TryOnStrings.showForMe),
            ),
            const SizedBox(height: AppSpacing.sm),
          ],
          OutlinedButton(
            onPressed: () => Navigator.of(context).pop(FaceShapeAction.again),
            child: Text(
              face == null
                  ? TryOnStrings.measureNow
                  : TryOnStrings.measureAgain,
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(TryOnStrings.faceEstimate, style: text.bodySmall),
        ],
      );
    },
  ),
);
