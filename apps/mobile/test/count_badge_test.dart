import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/ui_kit/ui_kit.dart';

void main() {
  testWidgets('a counted button keeps its name for a screen reader', (
    WidgetTester tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: IconButton(
            tooltip: 'Bag, 1 item',
            onPressed: () {},
            icon: const CountBadge(count: 1, child: Icon(Icons.shopping_bag)),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('1'), findsOneWidget);
    // Android reads the label and only falls back to the tooltip without one.
    expect(
      tester.getSemantics(find.byType(IconButton)),
      matchesSemantics(
        label: '',
        tooltip: 'Bag, 1 item',
        isButton: true,
        hasTapAction: true,
        hasFocusAction: true,
        isFocusable: true,
        hasEnabledState: true,
        isEnabled: true,
      ),
    );
  });
}
