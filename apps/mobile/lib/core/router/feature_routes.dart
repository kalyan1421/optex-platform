import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../features/account/account_routes.dart';
import '../../features/catalog/catalog_routes.dart';
import '../../features/clinical/clinical_routes.dart';
import '../../features/clinical/ui/care_hub_screen.dart';
import '../../features/commerce/commerce_routes.dart';
import '../../features/compare/compare_routes.dart';
import '../../features/engagement/engagement_routes.dart';
import '../../features/orders/orders_routes.dart';
import '../../features/try_on/try_on_routes.dart';
import 'routes.dart';

/// Splits the feature slices across the shell's four branches and the routes
/// that open over it.
///
/// Each slice still owns and exports one flat list of routes; this file only
/// decides which tab each of those routes belongs under. Doing the split here
/// rather than inside the slices is what let six of them be built in parallel
/// without any of them knowing a shell would exist.
///
/// [_pick] and [_except] match on `GoRoute.path`, which is always a `Routes`
/// constant — so a renamed path fails loudly at the call site below rather
/// than silently dropping a screen out of the app.
List<RouteBase> _pick(List<RouteBase> from, Set<String> paths) => from
    .where((RouteBase r) => r is GoRoute && paths.contains(r.path))
    .toList();

List<RouteBase> _except(List<RouteBase> from, Set<String> paths) => from
    .where((RouteBase r) => r is! GoRoute || !paths.contains(r.path))
    .toList();

/// Routes that must NOT sit inside the shell.
///
/// Checkout is the load-bearing one. A tab bar during payment is an escape
/// hatch straight out of a flow that has already created a server-side order,
/// and commerce has no customer-facing cancel for `pending_payment` — so a
/// stray tap leaves an unpaid order only staff can clear. The auth screens are
/// pre-session, prescription capture and try-on are full-bleed camera
/// surfaces.
///
/// The bag and the account pages open over the shell too: they are reached
/// from header icons on every tab rather than owning a tab, and each has its
/// own sticky actions that a tab bar underneath would crowd.
List<RouteBase> topLevelRoutes() => <RouteBase>[
  ..._except(accountRoutes(), <String>{Routes.branches}),
  ..._pick(commerceRoutes(), <String>{
    Routes.cart,
    Routes.checkout,
    Routes.orderConfirmation,
  }),
  ..._pick(clinicalRoutes(), <String>{Routes.prescriptionUpload}),
  ...engagementRoutes(),
  ...tryOnRoutes(),
];

/// One entry per branch, in bar order. Try-on sits between Branches and Eye
/// test in the bar but has no branch — see [AppShell].
List<List<RouteBase>> shellBranches() => <List<RouteBase>>[
  // Home — and all browsing reachable from it: search, lists, products.
  <RouteBase>[...catalogRoutes(), ...compareRoutes()],

  // Branches — find a shop, see its hours, book there.
  _pick(accountRoutes(), <String>{Routes.branches}),

  // Eye test — the clinical surfaces, behind a hub that gives them a front
  // door.
  <RouteBase>[
    GoRoute(
      path: Routes.care,
      builder: (BuildContext context, GoRouterState state) =>
          const CareHubScreen(),
    ),
    ..._except(clinicalRoutes(), <String>{Routes.prescriptionUpload}),
  ],

  // Orders — history, detail, tracking and receipts.
  ordersRoutes(),
];
