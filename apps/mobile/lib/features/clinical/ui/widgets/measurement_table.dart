import 'package:flutter/material.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';

/// One cell of a prescription card.
typedef RxCell = ({String label, String value});

/// A compact, read-only prescription grid, laid out the way an optician's
/// card is.
///
/// Rows are eyes (right before left, as written on every prescription in the
/// world), columns are measurements. A real table rather than a wrap of chips
/// so a customer can check their numbers against the paper in their hand.
///
/// Columns that are blank for both eyes are dropped by default — a distance
/// prescription with no ADD reads better as four columns than as five with a
/// row of dashes — so SPH, CYL, AXIS, ADD and PD fit a 375 px phone without
/// scrolling. Where they do not fit (a very small phone, or large text) the
/// table is turned: a row for each measurement, a column for each eye. Side by
/// side the figures would touch, and "-1.25-0.50" is not a prescription anyone
/// should have to read.
class MeasurementTable extends StatelessWidget {
  const MeasurementTable({
    super.key,
    required this.columns,
    required this.rightEye,
    required this.leftEye,
    this.keepEmptyColumns = false,
  });

  /// Column headings, e.g. `SPH`, `CYL`, `AXIS`, `ADD`, `PD`.
  final List<String> columns;

  /// Values for the right eye (OD), same length and order as [columns]. An em
  /// dash for blanks.
  final List<String> rightEye;

  /// Values for the left eye (OS).
  final List<String> leftEye;

  /// Show a column even when both eyes are blank in it.
  final bool keepEmptyColumns;

  static const String _blank = '—';

  /// Width the eye column and one value column need at normal text size.
  static const double _eyeWidth = 46;
  static const double _valueWidth = 42;

  String _at(List<String> values, int i) => i < values.length ? values[i] : '—';

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final List<int> shown = <int>[
      for (int i = 0; i < columns.length; i++)
        if (keepEmptyColumns ||
            _at(rightEye, i) != _blank ||
            _at(leftEye, i) != _blank)
          i,
    ];
    if (shown.isEmpty) return const SizedBox.shrink();

    final TextStyle? head = theme.textTheme.labelSmall?.copyWith(
      color: theme.colorScheme.onSurfaceVariant,
      fontWeight: FontWeight.w700,
      letterSpacing: 0.6,
    );
    final TextStyle? cell = theme.textTheme.labelLarge?.copyWith(
      fontWeight: FontWeight.w700,
      fontFeatures: const <FontFeature>[FontFeature.tabularFigures()],
    );
    final TextStyle? eye = theme.textTheme.labelMedium?.copyWith(
      fontWeight: FontWeight.w700,
      color: theme.colorScheme.primary,
    );

    Widget value(String text, TextStyle? style) => Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.sm),
      child: FittedBox(
        // Only ever shrinks, and only for an unusually long value on a narrow
        // phone; at 375 px a normal prescription renders at full size.
        fit: BoxFit.scaleDown,
        child: Text(text, style: style, maxLines: 1),
      ),
    );

    Widget eyeName(String label, String semantics) => Semantics(
      label: semantics,
      excludeSemantics: true,
      child: value(label, eye),
    );

    TableRow row(String label, String semantics, List<String> values) =>
        TableRow(
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.only(right: AppSpacing.sm),
              child: eyeName(label, semantics),
            ),
            for (final int i in shown) value(_at(values, i), cell),
          ],
        );

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
      decoration: BoxDecoration(
        color: theme.colorScheme.primary.withValues(alpha: 0.03),
        borderRadius: BorderRadius.circular(AppRadius.md),
        border: Border.all(color: theme.dividerColor),
      ),
      child: LayoutBuilder(
        builder: (BuildContext context, BoxConstraints box) {
          final bool fits =
              (_eyeWidth + shown.length * _valueWidth) * textGrowth(context) <=
              box.maxWidth;
          return Table(
            defaultVerticalAlignment: TableCellVerticalAlignment.middle,
            columnWidths: const <int, TableColumnWidth>{
              0: IntrinsicColumnWidth(),
            },
            defaultColumnWidth: const FlexColumnWidth(),
            border: TableBorder(
              horizontalInside: BorderSide(
                color: theme.dividerColor,
                width: 0.5,
              ),
            ),
            children: fits
                ? <TableRow>[
                    TableRow(
                      children: <Widget>[
                        value('EYE', head),
                        for (final int i in shown) value(columns[i], head),
                      ],
                    ),
                    row('Right', 'Right eye (OD)', rightEye),
                    row('Left', 'Left eye (OS)', leftEye),
                  ]
                : <TableRow>[
                    TableRow(
                      children: <Widget>[
                        value('EYE', head),
                        eyeName('Right', 'Right eye (OD)'),
                        eyeName('Left', 'Left eye (OS)'),
                      ],
                    ),
                    for (final int i in shown)
                      TableRow(
                        children: <Widget>[
                          value(columns[i], head),
                          value(_at(rightEye, i), cell),
                          value(_at(leftEye, i), cell),
                        ],
                      ),
                  ],
          );
        },
      ),
    );
  }
}

/// Formats an optional measurement for display.
///
/// Sphere, cylinder and add carry a sign on a real prescription — `+1.25` is a
/// different lens from `-1.25`, and dropping the plus makes them look
/// identical at a glance. Zero stays unsigned.
String formatSigned(double? value, {int decimals = 2}) {
  if (value == null) return '—';
  final String text = value.abs().toStringAsFixed(decimals);
  if (value > 0) return '+$text';
  if (value < 0) return '-$text';
  return text;
}

/// Formats an unsigned measurement (axis, PD).
String formatPlain(num? value, {int decimals = 0}) {
  if (value == null) return '—';
  return decimals == 0
      ? value.round().toString()
      : value.toDouble().toStringAsFixed(decimals);
}
