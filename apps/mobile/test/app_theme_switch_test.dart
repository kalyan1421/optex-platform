import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/theme/app_colors.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';

/// Adaptive switches (settings, address form) on iOS.
void main() {
  testWidgets('an adaptive switch on iOS is brand navy, not system green', (
    WidgetTester tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light.copyWith(platform: TargetPlatform.iOS),
        home: Scaffold(body: Switch.adaptive(value: true, onChanged: (_) {})),
      ),
    );

    // Material draws the iOS look itself rather than building a
    // CupertinoSwitch, so check the paint: the track of an on switch.
    expect(
      tester.renderObject(find.byType(Switch)),
      paints..rrect(color: AppColors.brandBlue),
    );
  });
}
