import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';

/// Android's 150% text setting as it has worked since Android 14: small text
/// grows by half, large sizes hardly at all. The test framework's own scaler
/// multiplies every size alike, which hides the faults this one shows: a box
/// sized with `textScaler.scale(<height>)` stays put while its text grows.
class AndroidLargeText extends TextScaler {
  const AndroidLargeText();

  /// Size in the layout, size on the screen. Straight lines in between.
  static const List<(double, double)> _table = <(double, double)>[
    (0, 0),
    (8, 12),
    (10, 15),
    (12, 18),
    (14, 22),
    (18, 24),
    (20, 26),
    (24, 30),
    (100, 100),
  ];

  @override
  double scale(double fontSize) {
    for (int i = 1; i < _table.length; i++) {
      final (double x1, double y1) = _table[i];
      if (fontSize > x1) continue;
      final (double x0, double y0) = _table[i - 1];
      return y0 + (y1 - y0) * (fontSize - x0) / (x1 - x0);
    }
    return fontSize;
  }

  @override
  double get textScaleFactor => 1.5;
}

/// Loads Roboto, the font Android phones draw this app in, under the name the
/// theme asks for. The test framework's default font is one square per letter,
/// far wider than any real one, so nothing would fit.
Future<void> loadPhoneFont() async {
  final String root = Platform.environment['FLUTTER_ROOT']!;
  final FontLoader loader = FontLoader(AppTheme.fontFamily);
  for (final String weight in <String>['Regular', 'Medium', 'Bold', 'Black']) {
    final Uint8List bytes = File(
      '$root/bin/cache/artifacts/material_fonts/Roboto-$weight.ttf',
    ).readAsBytesSync();
    loader.addFont(Future<ByteData>.value(ByteData.sublistView(bytes)));
  }
  await loader.load();
}

/// A phone [width] points wide with Android's large text.
void largeTextPhone(WidgetTester tester, double width) {
  tester.view.physicalSize = Size(width * 3, 900 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

/// Pass as `MaterialApp.builder`.
Widget largeTextBuilder(BuildContext context, Widget? child) => MediaQuery(
  data: MediaQuery.of(context).copyWith(textScaler: const AndroidLargeText()),
  child: child!,
);

/// Every text [finder] matches is drawn whole: no "…", no line cut off.
void expectWhole(WidgetTester tester, Finder finder) {
  final List<RenderParagraph> found = tester
      .renderObjectList<RenderParagraph>(
        find.descendant(
          of: finder,
          matching: find.byType(RichText),
          matchRoot: true,
        ),
      )
      .toList();
  expect(found, isNotEmpty, reason: 'nothing matches $finder');
  for (final RenderParagraph p in found) {
    final String text = p.text.toPlainText();
    expect(p.didExceedMaxLines, isFalse, reason: '"$text" is cut short');
    expect(
      p.size.height + 0.5,
      greaterThanOrEqualTo(p.getMinIntrinsicHeight(p.size.width)),
      reason: '"$text" is taller than its box',
    );
  }
}
