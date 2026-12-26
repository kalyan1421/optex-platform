import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

/// [routes] with each screen opened as a Material page: the phone's own
/// transition, and on an iPhone the swipe back from the left edge.
///
/// go_router does this by itself only under the `MaterialApp` of the separate
/// `material_ui` package. Under Flutter's own, which this app uses, it takes
/// the app for a bare one since version 18: every screen appeared at once and
/// swiping back did nothing.
List<RouteBase> asMaterialPages(List<RouteBase> routes) => <RouteBase>[
  for (final RouteBase route in routes)
    if (route is GoRoute) _asMaterialPage(route) else route,
];

GoRoute _asMaterialPage(GoRoute route) {
  final GoRouterWidgetBuilder? builder = route.builder;
  return GoRoute(
    path: route.path,
    name: route.name,
    caseSensitive: route.caseSensitive,
    parentNavigatorKey: route.parentNavigatorKey,
    redirect: route.redirect,
    onExit: route.onExit,
    metadata: route.metadata,
    pageBuilder:
        route.pageBuilder ??
        (builder == null
            ? null
            : (BuildContext context, GoRouterState state) => MaterialPage<void>(
                key: state.pageKey,
                name: state.name ?? state.path,
                arguments: <String, String>{
                  ...state.pathParameters,
                  ...state.uri.queryParameters,
                },
                restorationId: state.pageKey.value,
                child: builder(context, state),
              )),
    routes: asMaterialPages(route.routes),
  );
}
