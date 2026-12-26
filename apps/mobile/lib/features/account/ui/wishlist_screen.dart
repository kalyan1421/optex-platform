import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../catalog/catalog_links.dart';
import '../../../core/models/money.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers.dart' show OwnValue;
import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../catalog/domain/catalog_image.dart';
import '../../catalog/state/add_to_cart.dart';
import '../../commerce/state/cart_providers.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import '../domain/wishlist_item.dart';
import '../state/wishlist_providers.dart';
import '../../support/open_route.dart';
import '../../../core/reloading.dart';

/// Saved frames (P1-1), as a two-column grid.
///
/// "Move to bag" goes through the catalog's add-to-cart contract
/// (`addToCartHandlerProvider`), the same path every product card uses, so the
/// signed-out redirect and stock errors behave identically. Like the catalog
/// card it adds the frame on its own; lenses are chosen on the product page.
class WishlistScreen extends ConsumerWidget {
  const WishlistScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<List<WishlistItem>> wishlist = ref.watch(wishlistProvider);
    final int bag = ref.watch(cartItemCountProvider);
    final List<WishlistItem>? items = wishlist.ownValue;

    final Widget body;
    if (items != null && items.isEmpty) {
      body = AnimatedEmptyState(
        art: EmptyArt.wishlist,
        title: 'Nothing saved yet',
        message:
            'Tap the heart on any pair of frames to keep it here while you '
            'decide.',
        action: FilledButton.icon(
          onPressed: () => context.go(shopLocation(everything: true)),
          icon: const Icon(AppIcons.eyeglasses),
          label: const Text('Browse frames'),
        ),
      );
    } else if (items != null) {
      body = RefreshIndicator(
        onRefresh: () =>
            pullToRefresh(context, ref.read(wishlistProvider.notifier).refresh),
        child: _Grid(items: items),
      );
    } else if (wishlist.ownError != null) {
      body = AppErrorView(
        error: wishlist.ownError!,
        onRetry: () => ref.read(wishlistProvider.notifier).refresh(),
      );
    } else {
      body = const _GridSkeleton();
    }

    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.account),
        title: Text(
          items == null || items.isEmpty
              ? 'Wishlist'
              : 'Wishlist (${items.length})',
        ),
        actions: <Widget>[
          IconButton(
            tooltip: bag == 0
                ? 'Bag'
                : 'Bag, $bag ${bag == 1 ? 'item' : 'items'}',
            icon: CountBadge(count: bag, child: const Icon(AppIcons.bag)),
            onPressed: () => context.push(Routes.cart),
          ),
          const SizedBox(width: AppSpacing.xs),
        ],
      ),
      body: SafeArea(child: body),
    );
  }
}

class _Grid extends StatelessWidget {
  const _Grid({required this.items});

  final List<WishlistItem> items;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (BuildContext context, BoxConstraints constraints) {
        final SliverGridDelegate grid = wishlistGrid(
          context,
          constraints.maxWidth,
        );
        return GridView.builder(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(AppSpacing.md),
          gridDelegate: grid,
          itemCount: items.length,
          itemBuilder: (BuildContext context, int index) {
            final Widget card = _WishlistCard(
              key: ValueKey<String>(items[index].productId),
              item: items[index],
            );
            return index < 6 ? FadeSlideIn(index: index, child: card) : card;
          },
        );
      },
    );
  }
}

/// Two columns on a phone, three on anything wider. Each tile is a square
/// image plus a block for brand, two lines of name, price and the button, so
/// the height follows the width, and the block the customer's text size,
/// instead of clipping.
SliverGridDelegate wishlistGrid(BuildContext context, double width) {
  const double gap = AppSpacing.sm + AppSpacing.xs;
  final int columns = width >= 600 ? 3 : 2;
  final double tile =
      (width - AppSpacing.md * 2 - gap * (columns - 1)) / columns;
  return SliverGridDelegateWithFixedCrossAxisCount(
    crossAxisCount: columns,
    mainAxisSpacing: AppSpacing.md,
    crossAxisSpacing: gap,
    mainAxisExtent:
        tile - AppSpacing.sm * 2 + textBoxHeight(context, fixed: 48, text: 112),
  );
}

class _WishlistCard extends ConsumerStatefulWidget {
  const _WishlistCard({super.key, required this.item});

  final WishlistItem item;

  @override
  ConsumerState<_WishlistCard> createState() => _WishlistCardState();
}

class _WishlistCardState extends ConsumerState<_WishlistCard> {
  bool _moving = false;

  WishlistItem get item => widget.item;

  Future<void> _remove() async {
    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    final WishlistController wishlist = ref.read(wishlistProvider.notifier);
    try {
      await wishlist.remove(item.productId);
      messenger.showSnackBar(
        SnackBar(
          content: Text('${item.product.name} removed'),
          // Auto-dismiss even with an action (see cart_screen.dart `_snack`).
          persist: false,
          action: SnackBarAction(
            label: 'Undo',
            // Safe to fire and forget: `POST /wishlist/:id` is idempotent, so
            // an undo that arrives twice (or after a manual re-save) is a
            // no-op rather than a duplicate row.
            onPressed: () async {
              try {
                await wishlist.add(item.productId);
              } catch (error, stack) {
                final ApiException e = ApiException.from(error, stack);
                messenger.showSnackBar(SnackBar(content: Text(e.message)));
              }
            },
          ),
        ),
      );
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
      messenger.showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  Future<void> _moveToBag(AddToCartHandler handler) async {
    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    final GoRouter? router = GoRouter.maybeOf(context);
    final WishlistController wishlist = ref.read(wishlistProvider.notifier);
    final WishlistProduct product = item.product;
    setState(() => _moving = true);
    try {
      await handler(
        AddToCartIntent(
          productId: item.productId,
          slug: product.slug,
          name: product.name,
          priceKes: product.priceKes,
          imageUrl: resolveProductImageUrl(product.image),
        ),
      );
      // In the bag now, so it leaves the list. A failed removal is harmless:
      // the frame is in the bag either way, and the heart still works.
      try {
        await wishlist.remove(item.productId);
      } on ApiException {
        // Left on the list; nothing to tell them.
      }
      messenger.showSnackBar(
        SnackBar(
          content: Text('${product.name} is in your bag'),
          persist: false,
          action: router == null
              ? null
              : SnackBarAction(
                  label: 'View bag',
                  onPressed: () => router.push(Routes.cart),
                ),
        ),
      );
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
      messenger.showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _moving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final WishlistProduct product = item.product;
    final bool unavailable = !product.isActive;
    final AddToCartHandler? handler = ref.watch(addToCartHandlerProvider);
    final bool canOpen = product.slug.isNotEmpty;

    return PressScale(
      child: Material(
        color: theme.colorScheme.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.lg),
          side: BorderSide(color: theme.dividerColor),
        ),
        clipBehavior: Clip.antiAlias,
        child: ButtonInk(
          onTap: canOpen
              ? () => openRoute(context, Routes.productOf(product.slug))
              : null,
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.sm),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Stack(
                  children: <Widget>[
                    AspectRatio(
                      aspectRatio: 1,
                      child: _Image(
                        url: resolveProductImageUrl(product.image),
                        dimmed: unavailable,
                      ),
                    ),
                    Positioned(
                      top: 0,
                      right: 0,
                      child: IconButton(
                        key: ValueKey<String>('wishlist-remove-${product.id}'),
                        onPressed: _remove,
                        tooltip: 'Remove from wishlist',
                        style: IconButton.styleFrom(
                          backgroundColor: theme.colorScheme.surface,
                        ),
                        icon: Icon(
                          PhosphorIconsFill.heart,
                          size: 20,
                          color: theme.colorScheme.secondary,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.sm),
                if (product.brand != null && product.brand!.isNotEmpty)
                  Text(
                    product.brand!.toUpperCase(),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.labelSmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                      letterSpacing: 0.6,
                    ),
                  ),
                Text(
                  product.name,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodyMedium?.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  formatKes(product.priceKes),
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w800,
                    color: unavailable
                        ? theme.colorScheme.outline
                        : theme.colorScheme.onSurface,
                  ),
                ),
                const Spacer(),
                if (unavailable)
                  Container(
                    height: textBoxHeight(context, fixed: 12, text: 24),
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: theme.colorScheme.error.withValues(alpha: 0.08),
                      borderRadius: BorderRadius.circular(AppRadius.sm),
                    ),
                    child: FitTitle(
                      'No longer available',
                      style: theme.textTheme.labelMedium?.copyWith(
                        color: theme.colorScheme.error,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  )
                else if (handler != null)
                  SizedBox(
                    height: textBoxHeight(context, fixed: 12, text: 24),
                    child: OutlinedButton.icon(
                      key: ValueKey<String>('wishlist-move-${product.id}'),
                      onPressed: _moving ? null : () => _moveToBag(handler),
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(
                          horizontal: AppSpacing.sm,
                        ),
                        visualDensity: VisualDensity.compact,
                      ),
                      icon: _moving
                          ? const SizedBox(
                              width: 14,
                              height: 14,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(AppIcons.bag, size: 16),
                      // One line always: two would not fit the button.
                      label: const FitTitle('Move to bag'),
                    ),
                  )
                else if (canOpen)
                  SizedBox(
                    height: textBoxHeight(context, fixed: 12, text: 24),
                    child: TextButton(
                      onPressed: () =>
                          openRoute(context, Routes.productOf(product.slug)),
                      child: const Text('View frame'),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Image extends StatelessWidget {
  const _Image({required this.url, required this.dimmed});

  final String? url;
  final bool dimmed;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Widget placeholder = ColoredBox(
      color: theme.colorScheme.surfaceContainerHighest,
      child: Center(
        child: Icon(
          PhosphorIconsLight.eyeglasses,
          size: 36,
          color: theme.colorScheme.outline,
        ),
      ),
    );

    final Widget image = (url == null || url!.isEmpty)
        ? placeholder
        : LayoutBuilder(
            builder: (BuildContext context, BoxConstraints constraints) =>
                CachedNetworkImage(
                  imageUrl: url!,
                  // Decoded at tile size rather than the full upload.
                  memCacheWidth:
                      (constraints.maxWidth *
                              MediaQuery.devicePixelRatioOf(context))
                          .ceil(),
                  fit: BoxFit.contain,
                  placeholder: (BuildContext context, String _) => placeholder,
                  errorWidget: (BuildContext context, String _, Object _) =>
                      placeholder,
                ),
          );

    return ClipRRect(
      borderRadius: BorderRadius.circular(AppRadius.md),
      child: ColoredBox(
        color: theme.colorScheme.surfaceContainerLowest,
        child: Opacity(opacity: dimmed ? 0.5 : 1, child: image),
      ),
    );
  }
}

class _GridSkeleton extends StatelessWidget {
  const _GridSkeleton();

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Loading your saved frames',
      liveRegion: true,
      child: Shimmer(
        child: LayoutBuilder(
          builder: (BuildContext context, BoxConstraints constraints) =>
              GridView.builder(
                physics: const NeverScrollableScrollPhysics(),
                padding: const EdgeInsets.all(AppSpacing.md),
                gridDelegate: wishlistGrid(context, constraints.maxWidth),
                itemCount: 4,
                itemBuilder: (BuildContext context, int index) => const Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    AspectRatio(
                      aspectRatio: 1,
                      child: ShimmerBox(radius: AppRadius.md),
                    ),
                    SizedBox(height: AppSpacing.sm),
                    FractionallySizedBox(
                      alignment: Alignment.centerLeft,
                      widthFactor: 0.5,
                      child: ShimmerBox(height: 10),
                    ),
                    SizedBox(height: AppSpacing.sm),
                    ShimmerBox(height: 14),
                    SizedBox(height: AppSpacing.sm),
                    FractionallySizedBox(
                      alignment: Alignment.centerLeft,
                      widthFactor: 0.4,
                      child: ShimmerBox(height: 14),
                    ),
                  ],
                ),
              ),
        ),
      ),
    );
  }
}
