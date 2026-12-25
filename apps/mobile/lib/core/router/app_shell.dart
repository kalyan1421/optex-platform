import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/orders/state/orders_providers.dart'
    show ordersFeedProvider;
import '../../features/support/open_route.dart';
import '../../features/ui_kit/ui_kit.dart';
import '../providers.dart';
import '../theme/app_spacing.dart';
import 'routes.dart';

/// The tabs the current customer has used. A new, empty set when that changes.
final Provider<Set<int>> _usedTabsProvider = Provider<Set<int>>((Ref ref) {
  ref.watch(customerChangesProvider);
  return <int>{};
});

/// The five-tab bar every primary screen sits above.
///
/// Home, Branches, Try-on, Eye test, Orders — the things an optician's
/// customer comes back for. The bag and wishlist moved to the screen headers
/// (see [HeaderActions]) and the account opens from the avatar on Home, so no
/// tab is spent on something a header icon does as well.
///
/// Try-on is a tab in the bar but not a branch of the shell: it is a
/// full-bleed camera surface, so tapping it pushes the top-level try-on route
/// over the shell rather than switching to a tab with a bar under the camera.
///
/// Search is not a tab — it lives in the Home header. Notifications are not a
/// tab either: a badge-bearing tab for a notification feed is an engagement
/// pattern, not a navigation one.
class AppShell extends ConsumerWidget {
  const AppShell({super.key, required this.shell});

  /// Provided by `StatefulShellRoute.indexedStack`. Each branch keeps its own
  /// Navigator, which is what preserves per-tab back stacks and scroll
  /// position — so drilling into a product from Home leaves Orders untouched.
  final StatefulNavigationShell shell;

  /// Bar position of the try-on button, which has no branch behind it.
  static const int _tryOnSlot = 2;

  static const int _ordersSlot = 4;

  static int _slotForBranch(int branch) =>
      branch >= _tryOnSlot ? branch + 1 : branch;

  static int _branchForSlot(int slot) => slot > _tryOnSlot ? slot - 1 : slot;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    return PopScope(
      // Back on another tab's front page goes to Home first; only Home leaves
      // the app.
      canPop: shell.currentIndex == 0,
      onPopInvokedWithResult: (bool didPop, Object? _) {
        if (!didPop) shell.goBranch(0);
      },
      child: Scaffold(
        body: shell,
        bottomNavigationBar: DecoratedBox(
          decoration: BoxDecoration(
            border: Border(top: BorderSide(color: theme.dividerColor)),
          ),
          child: NavigationBar(
            selectedIndex: _slotForBranch(shell.currentIndex),
            onDestinationSelected: (int slot) => _onTap(context, ref, slot),
            // Always visible. Icon-only tabs assume a vocabulary a first-time
            // customer has not learned yet, and they are worse for screen
            // readers.
            labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
            // The filled icon and bold label mark the current tab; a tinted
            // pill behind it as well was one signal too many.
            indicatorColor: Colors.transparent,
            elevation: 0,
            height: kAppShellBarHeight - AppSpacing.sm,
            destinations: const <NavigationDestination>[
              NavigationDestination(
                icon: Icon(AppIcons.home),
                selectedIcon: _PopIn(child: Icon(AppIcons.homeFilled)),
                label: 'Home',
              ),
              NavigationDestination(
                icon: Icon(AppIcons.branches),
                selectedIcon: _PopIn(child: Icon(AppIcons.branchesFilled)),
                label: 'Branches',
              ),
              NavigationDestination(
                icon: Icon(AppIcons.tryOn),
                selectedIcon: Icon(AppIcons.tryOnFilled),
                label: 'Try on',
                tooltip: 'Try frames on with your camera',
              ),
              NavigationDestination(
                icon: Icon(AppIcons.eyeTest),
                selectedIcon: _PopIn(child: Icon(AppIcons.eyeTestFilled)),
                label: 'Eye test',
              ),
              NavigationDestination(
                icon: Icon(AppIcons.orders),
                selectedIcon: _PopIn(child: Icon(AppIcons.ordersFilled)),
                label: 'Orders',
              ),
            ],
          ),
        ),
      ),
    );
  }

  /// Tapping the tab you are already on pops that branch back to its root —
  /// the behaviour every major app has trained people to expect, and the only
  /// way out of a deep stack without repeated back presses.
  void _onTap(BuildContext context, WidgetRef ref, int slot) {
    if (slot == _tryOnSlot) {
      context.push(Routes.tryOn);
      return;
    }
    forgetDetour(GoRouter.of(context));
    final int branch = _branchForSlot(slot);
    // Every tab stays alive, so without this Orders would show the list as it
    // was when first opened. The old list stays up while the new one loads.
    if (slot == _ordersSlot && branch != shell.currentIndex) {
      ref.invalidate(ordersFeedProvider);
    }
    // A tab keeps the page left open in it, and that may be the last
    // customer's order. The first time this customer comes to a tab, it opens
    // on its front page.
    final Set<int> used = ref.read(_usedTabsProvider)..add(shell.currentIndex);
    shell.goBranch(
      branch,
      initialLocation: used.add(branch) || branch == shell.currentIndex,
    );
  }
}

/// Gives a tab's filled icon a small spring as it becomes the current tab.
class _PopIn extends StatefulWidget {
  const _PopIn({required this.child});

  final Widget child;

  @override
  State<_PopIn> createState() => _PopInState();
}

class _PopInState extends State<_PopIn> with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: AppMotion.slow,
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _controller.value = 1;
    } else if (_controller.isDismissed) {
      _controller.forward();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ScaleTransition(
    scale: CurvedAnimation(
      parent: _controller,
      curve: AppMotion.emphasized,
    ).drive(Tween<double>(begin: 0.7, end: 1)),
    child: widget.child,
  );
}

/// Minimum height the shell reserves, for screens that need to inset content
/// above the bar (a sticky checkout footer, for instance).
const double kAppShellBarHeight = 64 + AppSpacing.sm;
