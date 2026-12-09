import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:optex_mobile/features/support/fallback_back.dart';
import 'package:optex_mobile/features/support/open_route.dart';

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

  // A page that opens over a tab shell (like Account) and links to a screen
  // inside one of its tabs (like My prescriptions).
  GoRouter shellRouter(String initial) => GoRouter(
    initialLocation: initial,
    routes: <RouteBase>[
      GoRoute(
        path: '/over',
        builder: (BuildContext context, GoRouterState state) => Scaffold(
          appBar: AppBar(title: const Text('Over')),
          body: TextButton(
            onPressed: () => openRoute(context, '/tab-child'),
            child: const Text('open tab child'),
          ),
        ),
      ),
      StatefulShellRoute.indexedStack(
        builder: (_, _, StatefulNavigationShell shell) => shell,
        branches: <StatefulShellBranch>[
          StatefulShellBranch(
            routes: <RouteBase>[
              GoRoute(
                path: '/home',
                builder: (BuildContext context, GoRouterState state) =>
                    Scaffold(
                      appBar: AppBar(title: const Text('Home')),
                      body: TextButton(
                        onPressed: () => context.push('/over'),
                        child: const Text('open over'),
                      ),
                    ),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: <RouteBase>[
              GoRoute(
                path: '/tab-child',
                builder: (BuildContext context, GoRouterState state) =>
                    Scaffold(
                      appBar: AppBar(
                        leading: fallbackBack(context, '/home'),
                        title: const Text('Tab child'),
                      ),
                    ),
              ),
            ],
          ),
        ],
      ),
    ],
  );

  testWidgets('over the shell: a tab screen opens in its tab, no crash', (
    WidgetTester t,
  ) async {
    await t.pumpWidget(MaterialApp.router(routerConfig: shellRouter('/home')));
    await t.pumpAndSettle();
    await t.tap(find.text('open over'));
    await t.pumpAndSettle();
    await t.tap(find.text('open tab child'));
    await t.pumpAndSettle();

    expect(t.takeException(), isNull);
    expect(find.text('Tab child'), findsOneWidget);
    await t.tap(find.byType(BackButton));
    await t.pumpAndSettle();
    expect(find.text('Home'), findsOneWidget);
  });

  testWidgets('opened cold over nothing: the arrow goes back to that page', (
    WidgetTester t,
  ) async {
    await t.pumpWidget(MaterialApp.router(routerConfig: shellRouter('/over')));
    await t.pumpAndSettle();
    await t.tap(find.text('open tab child'));
    await t.pumpAndSettle();

    expect(find.text('Tab child'), findsOneWidget);
    expect(find.byType(BackButton), findsOneWidget);
    await t.tap(find.byType(BackButton));
    await t.pumpAndSettle();
    expect(find.text('Over'), findsOneWidget);
    expect(find.text('Tab child'), findsNothing);
  });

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
