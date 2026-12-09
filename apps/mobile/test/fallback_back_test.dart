import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:optex_mobile/features/support/fallback_back.dart';

/// A screen opened by link is the only page on its stack, so it must still
/// offer a way back — to its parent — instead of a dead end.
void main() {
  GoRouter router(String initial) => GoRouter(
    initialLocation: initial,
    routes: <RouteBase>[
      GoRoute(
        path: '/parent',
        builder: (BuildContext context, GoRouterState state) => Scaffold(
          appBar: AppBar(title: const Text('Parent')),
          body: TextButton(
            onPressed: () => context.push('/child'),
            child: const Text('open child'),
          ),
        ),
      ),
      GoRoute(
        path: '/child',
        builder: (BuildContext context, GoRouterState state) => Scaffold(
          appBar: AppBar(
            leading: fallbackBack(context, '/parent'),
            title: const Text('Child'),
          ),
        ),
      ),
    ],
  );

  testWidgets('opened cold: arrow goes to the parent', (WidgetTester t) async {
    await t.pumpWidget(MaterialApp.router(routerConfig: router('/child')));
    await t.pumpAndSettle();

    expect(find.byType(BackButton), findsOneWidget);
    await t.tap(find.byType(BackButton));
    await t.pumpAndSettle();
    expect(find.text('Parent'), findsOneWidget);
  });

  testWidgets('pushed: the normal arrow pops', (WidgetTester t) async {
    await t.pumpWidget(MaterialApp.router(routerConfig: router('/parent')));
    await t.pumpAndSettle();
    await t.tap(find.text('open child'));
    await t.pumpAndSettle();

    expect(find.byType(BackButton), findsOneWidget);
    await t.tap(find.byType(BackButton));
    await t.pumpAndSettle();
    expect(find.text('Parent'), findsOneWidget);
    expect(find.text('Child'), findsNothing);
  });

  testWidgets(
    'opened cold: system back goes to the parent, not out of the app',
    (WidgetTester t) async {
      await t.pumpWidget(MaterialApp.router(routerConfig: router('/child')));
      await t.pumpAndSettle();

      final bool handled = await t.binding.handlePopRoute();
      await t.pumpAndSettle();
      expect(handled, isTrue);
      expect(find.text('Parent'), findsOneWidget);
    },
  );

  testWidgets('pushed: system back pops as usual', (WidgetTester t) async {
    await t.pumpWidget(MaterialApp.router(routerConfig: router('/parent')));
    await t.pumpAndSettle();
    await t.tap(find.text('open child'));
    await t.pumpAndSettle();

    await t.binding.handlePopRoute();
    await t.pumpAndSettle();
    expect(find.text('Parent'), findsOneWidget);
    expect(find.text('Child'), findsNothing);
  });
}
