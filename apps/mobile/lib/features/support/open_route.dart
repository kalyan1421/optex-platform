import 'package:flutter/widgets.dart';
import 'package:go_router/go_router.dart';

/// Opens [location] the way `context.push` would, unless that would put a
/// second copy of the tab shell on the stack.
///
/// Account, the bag, the wishlist, notifications and try-on open over the tab
/// shell. Pushing a tab's screen from one of them (Account → My orders,
/// wishlist → a product) makes go_router build the shell a second time, and
/// the two copies share navigator keys: a debug build fails an assertion and
/// the tap does nothing. In that case this switches to the screen's tab with
/// `go` instead, which leaves the page on top, and remembers that page: the
/// screen's own back arrow (see `fallbackBack`) then returns to it.
///
/// Everywhere else, including a page over the shell when the shell is not on
/// the stack at all (opened cold from a link), it is an ordinary push.
void openRoute(BuildContext context, String location) =>
    openRouteOn(GoRouter.of(context), location);

/// [openRoute] for code that holds the router and no page of its own.
void openRouteOn(GoRouter router, String location) {
  if (wouldDuplicateShell(router, location)) {
    _detours[router] = (
      location: Uri.parse(location).toString(),
      before: router.routerDelegate.currentConfiguration,
    );
    router.go(location);
  } else {
    router.push(location);
  }
}

/// The pages that were open when [openRouteOn] last switched tabs, and the
/// screen it switched to.
final Expando<({String location, RouteMatchList before})> _detours =
    Expando<({String location, RouteMatchList before})>();

/// Puts back the pages [openRouteOn] left behind when it opened the screen
/// now showing (Account, under My appointments). False when this screen was
/// not opened that way, and the caller should go to its usual parent.
bool returnFromDetour(GoRouter router) {
  final ({String location, RouteMatchList before})? detour = _detours[router];
  if (detour == null) return false;
  final String now = router.routerDelegate.currentConfiguration.uri.toString();
  if (now != detour.location) return false;
  forgetDetour(router);
  router.restore(detour.before);
  return true;
}

/// Called when the customer moves on by themselves (a tap on the tab bar):
/// the way back is no longer to where they once came from.
void forgetDetour(GoRouter router) => _detours[router] = null;

/// Whether pushing [location] now would build the tab shell a second time:
/// the shell is already on the stack, something outside it sits on top, and
/// [location] is one of its tabs' screens.
@visibleForTesting
bool wouldDuplicateShell(GoRouter router, String location) {
  final List<RouteMatchBase> stack =
      router.routerDelegate.currentConfiguration.matches;
  if (stack.isEmpty || stack.last is ShellRouteMatch) return false;
  if (!stack.any((RouteMatchBase m) => m is ShellRouteMatch)) return false;
  return router.configuration
      .findMatch(Uri.parse(location))
      .matches
      .any((RouteMatchBase m) => m is ShellRouteMatch);
}
