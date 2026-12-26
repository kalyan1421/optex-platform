import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/support/fallback_back.dart';
import '../../features/support/open_route.dart';
import '../providers.dart';
import '../widgets/app_messenger.dart';
import '../widgets/async_views.dart';
import 'deep_links.dart';
import 'app_shell.dart';
import 'feature_routes.dart';
import 'material_pages.dart';
import 'routes.dart';

/// Routes that require a signed-in customer.
///
/// Deliberately a short list rather than a default-deny. SPEC-11 story 20 is
/// explicit that the whole catalog is browsable before the account wall, which
/// goes up at add-to-cart — so browsing, search, branches and product pages are
/// all open, and only the routes that touch a person's own data are gated.
const List<String> _protectedPrefixes = <String>[
  Routes.cart,
  Routes.checkout,
  Routes.orders,
  Routes.account,
  Routes.prescriptions,
  Routes.appointments,
  Routes.notifications,
  // Both /eye-records endpoints require a JWT. Without this an anonymous
  // visitor fills four steps of the intake form and only meets the 401 on
  // submit, losing the lot.
  Routes.eyeCare,
];

bool _requiresAuth(String location) => _protectedPrefixes.any(
  (String p) => location == p || location.startsWith('$p/'),
);

bool _isAuthScreen(String location) =>
    location == Routes.login ||
    location == Routes.signup ||
    location == Routes.forgotPassword;

/// Takes a customer who has just signed in off the sign-in pages.
///
/// `redirect` cannot do this on its own. It is re-run for the page at the
/// bottom of the stack, never for one opened over it with `push`, and every
/// sign-in link in the app pushes. The password was accepted, the session was
/// saved, and the login page simply stayed where it was.
///
/// Closes every sign-in page on top (login, and sign-up opened from it), which
/// leaves the customer where they were. When `from` names a different page (a
/// protected page they were stopped on the way to), that page opens next.
///
/// Returns false when a sign-in page is all there is, with nothing underneath
/// to return to. That one *is* the bottom of the stack, so `redirect` moves
/// the customer on.
bool leaveAuthScreens(GoRouter router) {
  // Nothing shown yet (a session restored while the app is still starting).
  if (router.routerDelegate.currentConfiguration.isEmpty) return false;
  if (!_isAuthScreen(router.state.matchedLocation)) return true;
  final String? from = router.state.uri.queryParameters['from'];
  while (_isAuthScreen(router.state.matchedLocation) && router.canPop()) {
    router.pop();
  }
  if (_isAuthScreen(router.state.matchedLocation)) return false;
  if (from != null && from.isNotEmpty && from != router.state.uri.toString()) {
    openRouteOn(router, from);
  }
  return true;
}

/// Takes a customer whose session has ended off a page that needs an account.
///
/// Only a page opened over another one: `redirect` sees to the page at the
/// bottom of the stack. Without this the page stayed where it was, and
/// everything on it failed with no way forward. Signing in brings it back.
void leaveProtectedPages(GoRouter router) {
  if (router.routerDelegate.currentConfiguration.isEmpty) return;
  if (!_requiresAuth(router.state.matchedLocation) || !router.canPop()) return;
  final String wanted = router.state.uri.toString();
  while (_requiresAuth(router.state.matchedLocation) && router.canPop()) {
    router.pop();
  }
  // The bottom page needs an account as well: `redirect` shows login there.
  if (_requiresAuth(router.state.matchedLocation)) return;
  unawaited(router.push('${Routes.login}?from=${Uri.encodeComponent(wanted)}'));
}

/// Bridges a Riverpod [AuthState] into something GoRouter will listen to.
class _AuthRefresh extends ChangeNotifier {
  _AuthRefresh(
    this._ref, {
    required this.closeAuthScreens,
    required this.onSessionEnded,
  }) {
    _ref.listen<AuthState>(authControllerProvider, (
      AuthState? previous,
      AuthState next,
    ) {
      final bool signedIn =
          next.isAuthenticated && !(previous?.isAuthenticated ?? false);
      // One or the other, never both. A refresh rebuilds the stack from the
      // address go_router last reported, which still holds a page closed a
      // moment ago, and a page cannot be closed right after a refresh either:
      // the router then holds new copies that no longer match what is shown.
      if (signedIn && closeAuthScreens()) return;
      // The same person with fresher details: nothing to re-route.
      if (previous?.status == next.status) return;
      if (next.expired) {
        onSessionEnded();
        showAppMessage('You have been signed out. Please sign in again.');
      }
      notifyListeners();
    });
  }

  final Ref _ref;

  /// [leaveAuthScreens]: whether the customer is now off the sign-in pages.
  final bool Function() closeAuthScreens;

  /// [leaveProtectedPages].
  final void Function() onSessionEnded;
}

final Provider<GoRouter> routerProvider = Provider<GoRouter>((Ref ref) {
  late final GoRouter router;
  final _AuthRefresh refresh = _AuthRefresh(
    ref,
    closeAuthScreens: () => leaveAuthScreens(router),
    onSessionEnded: () => leaveProtectedPages(router),
  );
  ref.onDispose(refresh.dispose);

  // A launch link (custom scheme or App Link) translated into an app route.
  // When there is one it must override go_router's own reading of the raw
  // platform value — see initialRouteFromLaunch.
  final String? launchRoute = initialRouteFromLaunch(
    WidgetsBinding.instance.platformDispatcher.defaultRouteName,
  );

  router = GoRouter(
    initialLocation: launchRoute ?? Routes.home,
    overridePlatformDefaultLocation: launchRoute != null,
    refreshListenable: refresh,
    redirect: (BuildContext context, GoRouterState state) {
      final AuthState auth = ref.read(authControllerProvider);
      final String location = state.matchedLocation;

      // Hold everything until the stored session has been resolved, so a
      // returning user never sees the login screen flash before their own
      // session loads.
      if (!auth.isResolved) return null;

      if (!auth.isAuthenticated && _requiresAuth(location)) {
        // Preserve intent: after signing in, finish what they were doing
        // rather than dumping them on the home screen (SPEC-11 P0-3).
        return '${Routes.login}?from=${Uri.encodeComponent(state.uri.toString())}';
      }

      if (auth.isAuthenticated && _isAuthScreen(location)) {
        final String? from = state.uri.queryParameters['from'];
        // Already decoded once by `queryParameters`. Decoding it again broke
        // any page whose own address holds a percent sign.
        return (from != null && from.isNotEmpty) ? from : Routes.home;
      }

      return null;
    },
    routes: <RouteBase>[
      ...asMaterialPages(topLevelRoutes()),
      // One Navigator per branch, so each tab keeps its own back stack and
      // scroll position. `indexedStack` keeps all five alive rather than
      // rebuilding on every switch — which is what makes the catalog slice's
      // non-auto-disposed list provider actually pay off.
      StatefulShellRoute.indexedStack(
        builder: (
          BuildContext context,
          GoRouterState state,
          StatefulNavigationShell shell,
        ) => AppShell(shell: shell),
        branches: <StatefulShellBranch>[
          for (final List<RouteBase> branch in shellBranches())
            StatefulShellBranch(routes: asMaterialPages(branch)),
        ],
      ),
    ],
    errorBuilder: (BuildContext context, GoRouterState state) => Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.home),
        title: const Text('Not found'),
      ),
      body: AppEmptyState(
        title: 'Page not found',
        message: 'That link may be old or incomplete.',
        icon: Icons.explore_off_outlined,
        action: FilledButton(
          onPressed: () => context.go(Routes.home),
          child: const Text('Go home'),
        ),
      ),
    ),
  );
  return router;
});
