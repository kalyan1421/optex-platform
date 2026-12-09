import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/account/state/wishlist_providers.dart';
import 'package:optex_mobile/features/clinical/ui/care_hub_screen.dart';
import 'package:optex_mobile/features/commerce/state/cart_providers.dart';

/// S18: the Eye test tab.
void main() {
  Future<void> pumpHub(WidgetTester tester, {bool reduceMotion = true}) async {
    tester.view.physicalSize = const Size(375, 812);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          wishlistIdsProvider.overrideWithValue(const <String>{}),
          cartItemCountProvider.overrideWithValue(0),
        ],
        child: MaterialApp(
          builder: (BuildContext context, Widget? child) => MediaQuery(
            data: MediaQuery.of(context)
                .copyWith(disableAnimations: reduceMotion),
            child: child!,
          ),
          home: const CareHubScreen(),
        ),
      ),
    );
  }

  testWidgets('hero, every service, the timeline and a sticky CTA fit at '
      '375x812', (WidgetTester tester) async {
    await pumpHub(tester);
    await tester.pumpAndSettle();

    expect(find.text('Eye test'), findsOneWidget);
    expect(find.text('Your eyes, looked after'), findsOneWidget);
    // The service card and the sticky bar.
    expect(find.text('Book an eye test'), findsNWidgets(2));
    for (final String title in <String>[
      'Send a prescription',
      'Your eye health',
      'My appointments',
      'My prescriptions',
      'Issued by our optometrists',
      'How it works',
      'Come in for your test',
    ]) {
      await tester.scrollUntilVisible(
        find.text(title),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text(title), findsOneWidget, reason: title);
    }
    expect(tester.takeException(), isNull);
  });

  testWidgets('signed out, it offers to sign in', (WidgetTester tester) async {
    await pumpHub(tester);
    await tester.pumpAndSettle();
    expect(find.text('Sign in'), findsOneWidget);
  });

  testWidgets('the hero art animates without errors', (
    WidgetTester tester,
  ) async {
    await pumpHub(tester, reduceMotion: false);
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pump(const Duration(seconds: 2));
    expect(tester.takeException(), isNull);
    // Unmount so the looping art stops before the test ends.
    await tester.pumpWidget(const SizedBox.shrink());
  });
}
