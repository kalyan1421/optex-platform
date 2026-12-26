import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/network/api_exception.dart';
import '../../../../core/providers.dart';
import '../../../account/domain/wishlist_item.dart';
import '../../../account/state/wishlist_providers.dart';
import '../../../support/sign_in_first.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../catalog_strings.dart';
import '../../domain/product.dart';
import 'catalog_sizes.dart';

/// The save-for-later heart, on product cards and the product page.
///
/// Optimistic: the heart fills (with a small pop) on tap and empties again
/// with a snackbar if the server refuses. Signed-out shoppers are sent to
/// sign-in and brought back here afterwards, rather than shown a heart that
/// silently does nothing.
class WishlistButton extends ConsumerWidget {
  const WishlistButton({
    super.key,
    required this.product,
    this.compact = false,
  });

  final Product product;

  /// Smaller, on a white disc — for overlaying a card's photo.
  final bool compact;

  Future<void> _onTap(BuildContext context, WidgetRef ref) async {
    final bool wasSignedIn = ref.read(authControllerProvider).isAuthenticated;
    if (!await signInFirst(context, ref) || !context.mounted) return;

    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    try {
      final WishlistController wishlist = ref.read(wishlistProvider.notifier);
      final bool saved;
      if (wasSignedIn) {
        saved = await wishlist.toggle(
          product.id,
          preview: WishlistProduct(
            id: product.id,
            slug: product.slug,
            name: product.name,
            brand: product.brand,
            priceKes: product.priceKes,
            image: product.primaryImageUrl,
            isActive: product.isActive,
          ),
        );
      } else {
        // The heart was empty because nobody was signed in. It may already be
        // on this account's list, and a toggle would take it off.
        await wishlist.add(product.id);
        saved = true;
      }
      messenger
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: Text(
              saved
                  ? CatalogStrings.wishlistAdded
                  : CatalogStrings.wishlistRemoved,
            ),
            duration: const Duration(seconds: 2),
          ),
        );
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
      messenger
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final bool saved = ref.watch(
      wishlistIdsProvider.select((Set<String> ids) => ids.contains(product.id)),
    );
    final String tooltip = saved
        ? CatalogStrings.wishlistRemoveTooltip
        : CatalogStrings.wishlistAddTooltip;
    final Widget heart = HeartIcon(
      filled: saved,
      size: compact ? CatalogSizes.discIcon : null,
      color: saved ? theme.colorScheme.secondary : theme.colorScheme.onSurface,
    );

    if (!compact) {
      return IconButton(
        onPressed: () => _onTap(context, ref),
        icon: heart,
        tooltip: tooltip,
      );
    }

    return Semantics(
      button: true,
      enabled: true,
      toggled: saved,
      label: tooltip,
      excludeSemantics: true,
      onTap: () => _onTap(context, ref),
      child: Material(
        color: theme.colorScheme.surface.withValues(alpha: 0.94),
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: () => _onTap(context, ref),
          child: Padding(
            padding: const EdgeInsets.all(CatalogSizes.disc),
            child: heart,
          ),
        ),
      ),
    );
  }
}

/// A heart that pops when it fills.
///
/// Swaps outline for filled and gives the filled one a short overshoot, so a
/// save is felt as well as seen. Emptying is instant: taking something off a
/// list does not need a flourish. Reduced motion skips the pop.
class HeartIcon extends StatefulWidget {
  const HeartIcon({
    super.key,
    required this.filled,
    required this.color,
    this.size,
  });

  final bool filled;

  /// Null takes the surrounding icon theme's size.
  final double? size;
  final Color color;

  @override
  State<HeartIcon> createState() => _HeartIconState();
}

class _HeartIconState extends State<HeartIcon>
    with SingleTickerProviderStateMixin {
  late final AnimationController _pop = AnimationController(
    vsync: this,
    duration: AppMotion.slow,
    value: 1,
  );

  @override
  void didUpdateWidget(covariant HeartIcon oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.filled && !oldWidget.filled) {
      if (MediaQuery.disableAnimationsOf(context)) {
        _pop.value = 1;
      } else {
        _pop.forward(from: 0);
      }
    }
  }

  @override
  void dispose() {
    _pop.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final Icon icon = Icon(
      widget.filled ? AppIcons.wishlistFilled : AppIcons.wishlist,
      size: widget.size,
      color: widget.color,
    );
    return ScaleTransition(
      scale: _pop.drive(
        TweenSequence<double>(<TweenSequenceItem<double>>[
          TweenSequenceItem<double>(
            tween: Tween<double>(
              begin: 0.6,
              end: 1.25,
            ).chain(CurveTween(curve: AppMotion.enter)),
            weight: 55,
          ),
          TweenSequenceItem<double>(
            tween: Tween<double>(
              begin: 1.25,
              end: 1,
            ).chain(CurveTween(curve: Curves.easeInOut)),
            weight: 45,
          ),
        ]),
      ),
      child: icon,
    );
  }
}
