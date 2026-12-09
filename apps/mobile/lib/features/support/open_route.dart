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
/// `go` instead, which leaves the page on top; the screen's own back arrow
/// (see `fallbackBack`) then leads to its tab's front page.
///
/// Everywhere else, including a page over the shell when the shell is not on
/// the stack at all (opened cold from a link), it is an ordinary push.
void openRoute(BuildContext context, String location) {
  final GoRouter router = GoRouter.of(context);
  if (wouldDuplicateShell(router, location)) {
    router.go(location);
  } else {
    router.push(location);
  }
}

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
