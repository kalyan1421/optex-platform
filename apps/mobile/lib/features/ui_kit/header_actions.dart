import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/router/routes.dart';
import '../account/state/wishlist_providers.dart';
import '../commerce/state/cart_providers.dart';
import 'app_icons.dart';
import 'ui_tokens.dart';

/// The icons on the right of a screen's header: optional search, then
/// wishlist and bag, each with a live count.
///
/// The bag lives here rather than in the tab bar, so it is one tap away from
/// every primary screen without spending a tab on it.
class HeaderActions extends ConsumerWidget {
  const HeaderActions({super.key, this.showSearch = false});

  final bool showSearch;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final int wishlist = ref.watch(wishlistIdsProvider).length;
    final int bag = ref.watch(cartItemCountProvider);

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (showSearch)
          IconButton(
            tooltip: 'Search',
            icon: const Icon(AppIcons.search),
            onPressed: () => context.push(Routes.search),
          ),
        IconButton(
          tooltip: wishlist == 0
              ? 'Wishlist'
              : 'Wishlist, $wishlist ${wishlist == 1 ? 'frame' : 'frames'}',
          icon: CountBadge(
            count: wishlist,
            child: const Icon(AppIcons.wishlist),
          ),
          onPressed: () => context.push(Routes.wishlist),
        ),
        IconButton(
          tooltip: bag == 0
              ? 'Bag'
              : 'Bag, $bag ${bag == 1 ? 'item' : 'items'}',
          icon: CountBadge(count: bag, child: const Icon(AppIcons.bag)),
          onPressed: () => context.push(Routes.cart),
        ),
      ],
    );
  }
}

/// A small count on the corner of an icon that pops when the number changes.
/// Nothing is drawn for zero.
class CountBadge extends StatelessWidget {
  const CountBadge({super.key, required this.count, required this.child});

  final int count;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    return Stack(
      clipBehavior: Clip.none,
      children: <Widget>[
        child,
        Positioned(
          right: -6,
          top: -4,
          child: AnimatedSwitcher(
            duration: AppMotion.medium,
            switchInCurve: AppMotion.emphasized,
            transitionBuilder: (Widget c, Animation<double> a) =>
                ScaleTransition(scale: a, child: c),
            child: count <= 0
                ? const SizedBox.shrink(key: ValueKey<int>(0))
                : Container(
                    key: ValueKey<int>(count),
                    constraints: const BoxConstraints(minWidth: 16),
                    height: 16,
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    decoration: BoxDecoration(
                      color: scheme.secondary,
                      borderRadius: BorderRadius.circular(AppRadius.pill),
                    ),
                    alignment: Alignment.center,
                    // The button's tooltip says the count in words. Read aloud,
                    // this number would replace it: Android said only "1".
                    child: Text(
                      count > 99 ? '99+' : '$count',
                      semanticsLabel: '',
                      style: TextStyle(
                        color: scheme.onSecondary,
                        fontSize: 10,
                        fontWeight: FontWeight.w700,
                        height: 1,
                      ),
                    ),
                  ),
          ),
        ),
      ],
    );
  }
}
