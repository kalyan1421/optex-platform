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
  'single_vision' => PhosphorIconsLight.eye,
  'reading' => PhosphorIconsLight.bookOpenText,
  'bifocal' => PhosphorIconsLight.circleHalf,
  'progressive' => PhosphorIconsLight.gradient,
  'anti_glare' => AppIcons.sparkle,
  'blue_light' => PhosphorIconsLight.monitor,
  'scratch_resistant' => AppIcons.shield,
  'photochromic' => PhosphorIconsLight.sun,
  _ when option.isCoating => PhosphorIconsLight.drop,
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
          selected ? AppIcons.checkCircle : PhosphorIconsLight.circle,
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
            child: ButtonInk(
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
                    // Wraps between the two parts, never inside a price.
                    <String>[
                      'Frame ${formatKes(frameKes)}',
                      '· $lenses',
                    ].map((String s) => s.replaceAll(' ', '\u00A0')).join(' '),
                    maxLines: 2,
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

    final List<String> columns = <String>[
      'SPH',
      'CYL',
      'AXIS',
      if (add) 'ADD',
      if (pdPerEye) 'PD',
    ];
    List<String> values(EyePower p) => <String>[
      formatPower(p.sphere),
      formatPower(p.cylinder),
      formatAxis(p.axis),
      if (add) formatPower(p.add),
      if (pdPerEye) formatPd(p.pd),
    ];
    final List<String> right = values(rx.right);
    final List<String> left = values(rx.left);

    // One row per eye while the figures have room between them; otherwise one
    // row per measurement, so they are never cut or run together.
    List<TableRow> rows({required bool perEye}) => perEye
        ? <TableRow>[
            TableRow(
              children: <Widget>[
                text('', head),
                for (final String c in columns) text(c, head),
              ],
            ),
            TableRow(
              children: <Widget>[
                text('Right', head, start: true),
                for (final String v in right) text(v, cell),
              ],
            ),
            TableRow(
              children: <Widget>[
                text('Left', head, start: true),
                for (final String v in left) text(v, cell),
              ],
            ),
          ]
        : <TableRow>[
            TableRow(
              children: <Widget>[
                text('', head),
                text('Right', head),
                text('Left', head),
              ],
            ),
            for (int i = 0; i < columns.length; i++)
              TableRow(
                children: <Widget>[
                  text(columns[i], head, start: true),
                  text(right[i], cell),
                  text(left[i], cell),
                ],
              ),
          ];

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
          child: LayoutBuilder(
            builder: (BuildContext context, BoxConstraints box) => Table(
              defaultVerticalAlignment: TableCellVerticalAlignment.middle,
              columnWidths: const <int, TableColumnWidth>{
                0: FlexColumnWidth(1.3),
              },
              children: rows(
                perEye:
                    (columns.length + 1.3) * 40 * textGrowth(context) <=
                    box.maxWidth,
              ),
            ),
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
