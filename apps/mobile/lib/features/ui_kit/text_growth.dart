import 'dart:math' as math;

import 'package:flutter/widgets.dart';

/// How much taller small text is drawn at the customer's text size: 1 at the
/// normal setting, about 1.6 at Android's 150%.
///
/// Use this, never `textScaler.scale(<height of a box>)`, to grow a box that
/// holds text. Since Android 14 the system enlarges small text by the full
/// amount and large sizes hardly at all, so scaling a 116-point box returns
/// about 116 points while the 14-point text inside it grows by half: the text
/// no longer fits and its last line (the price, on a product card) is cut off.
///
/// Never below 1, so a customer who picks smaller text keeps the same layout.
double textGrowth(BuildContext context) {
  final TextScaler scaler = MediaQuery.textScalerOf(context);
  return math.max(1, math.max(scaler.scale(12) / 12, scaler.scale(14) / 14));
}

/// Height of a box made of [text] points of text lines, which grow with the
/// customer's text size, and [fixed] points of everything that does not:
/// padding, gaps, pictures.
double textBoxHeight(
  BuildContext context, {
  required double text,
  double fixed = 0,
}) => fixed + text * textGrowth(context);
