import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/theme/app_colors.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';

/// Strong enough a blue, indigo or violet to be seen as one.
bool _blue(Color c) {
  final HSVColor hsv = HSVColor.fromColor(c);
  return hsv.hue > 185 &&
      hsv.hue < 290 &&
      hsv.saturation > 0.08 &&
      hsv.value > 0.08;
}

double _contrast(Color a, Color b) {
  final double x = a.computeLuminance() + 0.05;
  final double y = b.computeLuminance() + 0.05;
  return x > y ? x / y : y / x;
}

void main() {
  final ColorScheme s = AppTheme.dark.colorScheme;

  test('the dark theme has no blue', () {
    final Map<String, Color> all = <String, Color>{
      'primary': s.primary,
      'primaryContainer': s.primaryContainer,
      'onPrimaryContainer': s.onPrimaryContainer,
      'secondaryContainer': s.secondaryContainer,
      'onSecondaryContainer': s.onSecondaryContainer,
      'tertiary': s.tertiary,
      'tertiaryContainer': s.tertiaryContainer,
      'surface': s.surface,
      'surfaceDim': s.surfaceDim,
      'surfaceBright': s.surfaceBright,
      'surfaceContainerLowest': s.surfaceContainerLowest,
      'surfaceContainerLow': s.surfaceContainerLow,
      'surfaceContainer': s.surfaceContainer,
      'surfaceContainerHigh': s.surfaceContainerHigh,
      'surfaceContainerHighest': s.surfaceContainerHighest,
      'onSurface': s.onSurface,
      'onSurfaceVariant': s.onSurfaceVariant,
      'outline': s.outline,
      'outlineVariant': s.outlineVariant,
      'inverseSurface': s.inverseSurface,
      'inversePrimary': s.inversePrimary,
      'page': AppTheme.dark.scaffoldBackgroundColor,
      'divider': AppTheme.dark.dividerColor,
      'info': AppColors.info.toneFor(Brightness.dark),
      'brandBlue': AppColors.brandBlue.toneFor(Brightness.dark),
      for (final (int i, Color c) in AppColors.darkTileTints.indexed)
        'tile $i': c,
      for (final (int i, Color c) in AppColors.hero(Brightness.dark).indexed)
        'hero $i': c,
      for (final (int i, Color c) in AppColors.night(Brightness.dark).indexed)
        'night $i': c,
    };
    expect(<String>[
      for (final MapEntry<String, Color> e in all.entries)
        if (_blue(e.value)) e.key,
    ], isEmpty);
  });

  test('dark text can be read on every dark surface', () {
    for (final Color page in <Color>[
      AppColors.darkBackground,
      AppColors.darkSurface,
      AppColors.darkRaised,
    ]) {
      for (final Color ink in <Color>[
        AppColors.darkText,
        AppColors.darkMuted,
        AppColors.darkAccent,
        AppColors.darkSuccess,
        AppColors.darkDanger,
        AppColors.darkInfo,
      ]) {
        expect(_contrast(ink, page), greaterThan(4.5), reason: '$ink on $page');
      }
    }
    expect(_contrast(s.onPrimary, s.primary), greaterThan(4.5));
    expect(_contrast(s.onError, s.error), greaterThan(4.5));
  });

  test('white words and black frames both show on the photo tiles', () {
    for (final Color tile in AppColors.darkTileTints) {
      expect(_contrast(Colors.white, tile), greaterThan(4.5));
      expect(_contrast(Colors.black, tile), greaterThan(3));
    }
  });

  test('light mode keeps the brand navy', () {
    expect(AppTheme.light.colorScheme.primary, AppColors.brandBlue);
    expect(AppColors.brandBlue.toneFor(Brightness.light), AppColors.brandBlue);
  });

  test('no screen paints brand navy without asking the mode', () {
    final RegExp bare = RegExp(r'AppColors\.brandBlue(?!\.tone)');
    final List<String> found = <String>[
      for (final File f
          in Directory('lib/features')
              .listSync(recursive: true)
              .whereType<File>()
              .where((File f) => f.path.endsWith('.dart')))
        if (bare.hasMatch(f.readAsStringSync())) f.uri.pathSegments.last,
    ];
    // Each of these picks between a light and a dark colour itself.
    expect(found.toSet(), <String>{
      'banner_carousel.dart',
      'offline_banner.dart',
      'scan_picker.dart',
    });
  });
}
