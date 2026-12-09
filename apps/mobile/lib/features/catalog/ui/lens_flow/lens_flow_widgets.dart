import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../../core/models/money.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../data/manual_power.dart';
import '../../domain/lens_option.dart';

/// The glyph for a lens type or coating, by its owner-set `code`. Unknown
/// codes get a neutral glyph rather than a wrong one.
IconData lensOptionIcon(LensOption option) => switch (option.code) {
  'frame_only' => AppIcons.eyeglasses,
  'single_vision' => PhosphorIconsRegular.eye,
  'reading' => PhosphorIconsRegular.bookOpenText,
  'bifocal' => PhosphorIconsRegular.circleHalf,
  'progressive' => PhosphorIconsRegular.gradient,
  'anti_glare' => AppIcons.sparkle,
  'blue_light' => PhosphorIconsRegular.monitor,
  'scratch_resistant' => AppIcons.shield,
  'photochromic' => PhosphorIconsRegular.sun,
  _ when option.isCoating => PhosphorIconsRegular.drop,
  _ => AppIcons.eyeglasses,
};

/// "+KSh 2,500" for an add-on, or "No extra cost".
String addOnPrice(num kes) => kes > 0 ? '+${formatKes(kes)}' : 'No extra cost';

/// "9 Dec 2026" in the phone's time zone, or null.
String? shortDate(DateTime? when) =>
    when == null ? null : DateFormat('d MMM y').format(when.toLocal());

/// How the trailing edge of an [LensOptionCard] shows selection.
enum CardControl { chevron, check }

/// A tappable option: icon, title with an optional tag, a line (or points)
/// of description, and a price. Hairline border; the brand colour marks the
/// selected one.
class LensOptionCard extends StatelessWidget {
  const LensOptionCard({
    super.key,
    required this.icon,
    required this.title,
    required this.onTap,
    this.subtitle,
    this.points = const <String>[],
    this.tag,
    this.price,
    this.selected = false,
    this.control = CardControl.chevron,
  });

  final IconData icon;
  final String title;
  final String? subtitle;

  /// Description points, each on its own line with a tick.
  final List<String> points;
  final String? tag;
  final String? price;
  final bool selected;
  final CardControl control;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    final Duration duration = MediaQuery.disableAnimationsOf(context)
        ? Duration.zero
        : AppMotion.fast;

    final Widget trailing = switch (control) {
      CardControl.chevron => Icon(
        AppIcons.chevronRight,
        size: 20,
        color: selected ? scheme.primary : scheme.onSurfaceVariant,
      ),
      CardControl.check => AnimatedSwitcher(
        duration: duration,
        child: Icon(
          selected ? AppIcons.checkCircle : PhosphorIconsRegular.circle,
          key: ValueKey<bool>(selected),
          size: 24,
          color: selected ? scheme.primary : scheme.outline,
        ),
      ),
    };

    return Semantics(
      button: true,
      selected: selected,
      child: PressScale(
        child: AnimatedContainer(
          duration: duration,
          curve: AppMotion.enter,
          decoration: BoxDecoration(
            color: selected
                ? scheme.primary.withValues(alpha: 0.04)
                : scheme.surface,
            borderRadius: BorderRadius.circular(AppRadius.lg),
            border: Border.all(
              color: selected ? scheme.primary : theme.dividerColor,
              width: selected ? 1.5 : 1,
            ),
          ),
          child: Material(
            type: MaterialType.transparency,
            child: InkWell(
              borderRadius: BorderRadius.circular(AppRadius.lg),
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.all(AppSpacing.md),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    _IconBadge(icon: icon, selected: selected),
                    const SizedBox(width: AppSpacing.md),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          if (tag != null) ...<Widget>[
                            TagChip(label: tag!),
                            const SizedBox(height: AppSpacing.xs),
                          ],
                          Text(
                            title,
                            style: theme.textTheme.titleSmall?.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          if (subtitle != null) ...<Widget>[
                            const SizedBox(height: 2),
                            Text(
                              subtitle!,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.bodySmall?.copyWith(
                                color: scheme.onSurfaceVariant,
                              ),
                            ),
                          ],
                          for (final String point in points)
                            Padding(
                              padding: const EdgeInsets.only(
                                top: AppSpacing.xs,
                              ),
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: <Widget>[
                                  Padding(
                                    padding: const EdgeInsets.only(top: 2),
                                    child: Icon(
                                      AppIcons.check,
                                      size: 14,
                                      color: scheme.primary,
                                    ),
                                  ),
                                  const SizedBox(width: AppSpacing.xs),
                                  Expanded(
                                    child: Text(
                                      point,
                                      style: theme.textTheme.bodySmall
                                          ?.copyWith(
                                            color: scheme.onSurfaceVariant,
                                          ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          if (price != null) ...<Widget>[
                            const SizedBox(height: AppSpacing.sm),
                            Text(
                              price!,
                              style: theme.textTheme.bodyMedium?.copyWith(
                                fontWeight: FontWeight.w700,
                                color: scheme.primary,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                    const SizedBox(width: AppSpacing.sm),
                    trailing,
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _IconBadge extends StatelessWidget {
  const _IconBadge({required this.icon, required this.selected});

  final IconData icon;
  final bool selected;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    return Container(
      width: 44,
      height: 44,
      decoration: BoxDecoration(
        color: scheme.primary.withValues(alpha: selected ? 0.14 : 0.07),
        borderRadius: BorderRadius.circular(AppRadius.md),
      ),
      alignment: Alignment.center,
      child: Icon(icon, size: 24, color: scheme.primary),
    );
  }
}

/// A small heading inside a step: bold label, optional quiet line under it.
class FlowGroupLabel extends StatelessWidget {
  const FlowGroupLabel(this.title, {super.key, this.subtitle});

  final String title;
  final String? subtitle;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(top: AppSpacing.lg, bottom: AppSpacing.sm),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            title,
            style: theme.textTheme.titleSmall?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
          if (subtitle != null)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                subtitle!,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// The big title and helper line at the top of each step.
class StepIntro extends StatelessWidget {
  const StepIntro({super.key, required this.title, required this.message});

  final String title;
  final String message;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          title,
          style: theme.textTheme.titleLarge?.copyWith(
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: AppSpacing.xs),
        Text(
          message,
          style: theme.textTheme.bodyMedium?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          ),
        ),
      ],
    );
  }
}

/// "Frame + lenses" and the preview total, for the sticky bar. A display sum
/// only — the bag and checkout show the server's own totals.
class FrameLensPrice extends StatelessWidget {
  const FrameLensPrice({
    super.key,
    required this.frameKes,
    required this.lensKes,
  });

  final num frameKes;
  final num lensKes;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final String lenses = lensKes > 0
        ? 'Lenses ${formatKes(lensKes)}'
        : 'Lenses included';
    return Semantics(
      container: true,
      label:
          'Frame ${formatKes(frameKes)}, $lenses, '
          'together ${formatKes(frameKes + lensKes)}',
      child: ExcludeSemantics(
        child: Row(
          children: <Widget>[
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    'Frame + lenses',
                    style: theme.textTheme.labelMedium?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  Text(
                    'Frame ${formatKes(frameKes)} · $lenses',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: AppSpacing.sm),
            Text(
              formatKes(frameKes + lensKes),
              style: theme.textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w800,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A prescription's numbers as a small Right / Left table: SPH, CYL, AXIS,
/// then ADD and per-eye PD when it has them, and a single PD underneath.
class PowerTable extends StatelessWidget {
  const PowerTable({super.key, required this.prescription});

  final SavedPrescriptionRef prescription;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final SavedPrescriptionRef rx = prescription;
    final bool add = rx.hasAdd;
    final bool pdPerEye = rx.hasPdPerEye;
    final TextStyle? head = theme.textTheme.labelSmall?.copyWith(
      color: theme.colorScheme.onSurfaceVariant,
      fontWeight: FontWeight.w600,
    );
    final TextStyle? cell = theme.textTheme.bodySmall?.copyWith(
      fontFeatures: const <FontFeature>[FontFeature.tabularFigures()],
      fontWeight: FontWeight.w600,
    );

    Widget text(String value, TextStyle? style, {bool start = false}) =>
        Padding(
          padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
          child: Text(
            value,
            maxLines: 1,
            softWrap: false,
            overflow: TextOverflow.fade,
            textAlign: start ? TextAlign.start : TextAlign.center,
            style: style,
          ),
        );

    TableRow eye(String label, EyePower p) => TableRow(
      children: <Widget>[
        text(label, head, start: true),
        text(formatPower(p.sphere), cell),
        text(formatPower(p.cylinder), cell),
        text(formatAxis(p.axis), cell),
        if (add) text(formatPower(p.add), cell),
        if (pdPerEye) text(formatPd(p.pd), cell),
      ],
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Container(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm),
          decoration: BoxDecoration(
            color: theme.colorScheme.surfaceContainerLowest,
            borderRadius: BorderRadius.circular(AppRadius.sm),
            border: Border.all(color: theme.dividerColor),
          ),
          child: Table(
            defaultVerticalAlignment: TableCellVerticalAlignment.middle,
            columnWidths: const <int, TableColumnWidth>{
              0: FlexColumnWidth(1.3),
            },
            children: <TableRow>[
              TableRow(
                children: <Widget>[
                  text('', head),
                  text('SPH', head),
                  text('CYL', head),
                  text('AXIS', head),
                  if (add) text('ADD', head),
                  if (pdPerEye) text('PD', head),
                ],
              ),
              eye('Right', rx.right),
              eye('Left', rx.left),
            ],
          ),
        ),
        if (rx.pd != null)
          Padding(
            padding: const EdgeInsets.only(top: AppSpacing.xs),
            child: Text(
              'PD ${formatPd(rx.pd)} mm',
              style: theme.textTheme.bodySmall?.copyWith(
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
      ],
    );
  }
}
