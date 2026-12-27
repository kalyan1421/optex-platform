import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../core/router/routes.dart';
import '../../core/theme/app_theme.dart';
import 'ui/try_on_screen.dart';

/// The try-on slice's routes. Mounted top-level (outside the shell) by
/// `core/router/feature_routes.dart`: it is a full-bleed camera surface.
/// Public: trying frames on needs no account. `?product=<slug>` preselects a
/// frame, the same query the storefront's `/try-on` takes.
List<RouteBase> tryOnRoutes() => <RouteBase>[
  GoRoute(
    path: Routes.tryOn,
    // Always dark, like any camera, so it takes the dark theme's colours in
    // light mode too.
    builder: (BuildContext context, GoRouterState state) => Theme(
      data: AppTheme.dark,
      child: TryOnScreen(initialSlug: state.uri.queryParameters['product']),
    ),
  ),
];
