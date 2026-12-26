import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:optex_mobile/core/router/app_router.dart';
import 'package:optex_mobile/core/router/routes.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';

import 'support/catalog_fakes.dart';

/// Screens open as the phone's own pages. go_router 18 stopped doing that for
/// this app, and an iPhone could no longer swipe back.
void main() {
  Future<GoRouter> open(WidgetTester tester) async {
    usePhoneSize(tester);
    final ProviderContainer container = ProviderContainer(
      retry: (_, _) => null,
      overrides: catalogOverrides(FakeCatalogRepository()).cast(),
    );
    addTearDown(container.dispose);
    final GoRouter router = container.read(routerProvider);
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp.router(theme: AppTheme.light, routerConfig: router),
      ),
    );
    await settle(tester);
    return router;
  }

  String location(GoRouter router) =>
      router.routerDelegate.currentConfiguration.last.matchedLocation;

  for (final (String what, String path) in <(String, String)>[
    ('a page inside a tab', Routes.shop),
    ('a page over the tabs', Routes.login),
  ]) {
    testWidgets('on an iPhone, swiping from the left edge closes $what', (
      WidgetTester tester,
    ) async {
      final GoRouter router = await open(tester);
      final String home = location(router);
      router.push(path);
      await settle(tester);
      expect(location(router), path);

      await tester.flingFrom(const Offset(4, 400), const Offset(320, 0), 1200);
      await settle(tester);
      expect(location(router), home);
    }, variant: TargetPlatformVariant.only(TargetPlatform.iOS));
  }
}
