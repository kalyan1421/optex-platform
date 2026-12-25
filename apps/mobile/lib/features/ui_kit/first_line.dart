import 'dart:math' as math;

import 'package:flutter/widgets.dart';

/// Height one line of [style] is drawn at, at the customer's text size.
double lineHeightOf(BuildContext context, TextStyle? style) {
  final TextStyle text = DefaultTextStyle.of(context).style.merge(style);
  return MediaQuery.textScalerOf(context).scale(text.fontSize ?? 14) *
      (text.height ?? 1.2);
}

/// Something small beside text that can run over several lines (an icon, a
/// numbered dot), centred on the text's first line.
///
/// Put it first in a `Row` aligned to the start. A fixed top padding only fits
/// one text size: at large text the line grows, the icon does not, and it ends
/// up floating above the words.
class FirstLine extends StatelessWidget {
  const FirstLine({
    super.key,
    required this.style,
    required this.extent,
    required this.child,
  });

  /// The style of the text beside it.
  final TextStyle? style;

  /// Height of [child].
  final double extent;
  final Widget child;

  @override
  Widget build(BuildContext context) => SizedBox(
    height: math.max(extent, lineHeightOf(context, style)),
    child: Center(widthFactor: 1, child: child),
  );
}

/// [FirstLine] for a plain icon.
class FirstLineIcon extends StatelessWidget {
  const FirstLineIcon(
    this.icon, {
    super.key,
    required this.size,
    required this.style,
    this.color,
  });

  final IconData icon;
  final double size;
  final TextStyle? style;
  final Color? color;

  @override
  Widget build(BuildContext context) => FirstLine(
    style: style,
    extent: size,
    child: Icon(icon, size: size, color: color),
  );
}
