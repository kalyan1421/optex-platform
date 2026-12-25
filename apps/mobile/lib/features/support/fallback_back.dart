import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import 'open_route.dart';

/// A back arrow for screens that can be the first page on their stack.
///
/// Routes are declared flat, so a screen opened by `go` (a deep link, a push
/// notification, the redirect after sign-in) has nothing under it to pop, and
/// the AppBar draws no arrow at all. Pass the result as `AppBar.leading`: when
/// there is something to pop it returns null and the normal arrow shows; when
/// there is not, the arrow goes to [parent] instead of leaving a dead end.
///
/// Android's system back follows the arrow too. A [PopScope] applies to its
/// whole page wherever it sits in it, so the one inside the arrow is enough;
/// without it, back from a screen opened by a notification closed the app.
///
/// A tab's screen opened from a page over the shell (Account → My
/// prescriptions) is the first page on its tab's navigator, so the AppBar,
/// which only looks at that navigator, draws no arrow. The router can still
/// pop back to the page underneath, so the arrow does that.
///
/// When [openRoute] switched tabs to show this screen, the arrow returns to
/// the page the customer was on (Account), not to [parent].
///
/// Returns null outside a [GoRouter] (a screen rendered on its own, as widget
/// tests do), where the AppBar's own default applies.
Widget? fallbackBack(BuildContext context, String parent) {
  final GoRouter? router = GoRouter.maybeOf(context);
  if (router == null) return null;
  // The AppBar draws its own arrow when this screen's navigator can pop.
  if (Navigator.maybeOf(context)?.canPop() ?? false) return null;
  if (router.canPop()) return BackButton(onPressed: router.pop);
  void leave() {
    if (!returnFromDetour(router)) router.go(parent);
  }

  return PopScope(
    canPop: false,
    onPopInvokedWithResult: (bool didPop, Object? _) {
      if (!didPop) leave();
    },
    child: BackButton(onPressed: leave),
  );
}
