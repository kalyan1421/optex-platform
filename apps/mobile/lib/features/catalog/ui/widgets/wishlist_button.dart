import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/network/api_exception.dart';
import '../../../../core/providers.dart';
import '../../../../core/router/routes.dart';
import '../../../account/domain/wishlist_item.dart';
import '../../../account/state/wishlist_providers.dart';
import '../../catalog_strings.dart';
import '../../domain/product.dart';

/// The save-for-later heart, on product cards and the product page.
///
/// Optimistic: the icon flips on tap and flips back with a snackbar if the
/// server refuses. Signed-out shoppers are sent to sign-in and brought back
/// here afterwards, rather than shown a heart that silently does nothing.
class WishlistButton extends ConsumerWidget {
  const WishlistButton({
    super.key,
    required this.product,
    this.compact = false,
  });

  final Product product;

  /// Smaller, on a translucent disc — for overlaying a card's photo.
  final bool compact;

  Future<void> _onTap(BuildContext context, WidgetRef ref) async {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      final String from = Uri.encodeComponent(Routes.productOf(product.slug));
      context.push('${Routes.login}?from=$from');
      return;
    }

    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    try {
      final bool saved = await ref
          .read(wishlistProvider.notifier)
          .toggle(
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
    } on ApiException catch (e) {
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

    final Icon icon = Icon(
      saved ? Icons.favorite_rounded : Icons.favorite_border_rounded,
      color: saved ? theme.colorScheme.error : theme.colorScheme.onSurface,
      size: compact ? 18 : 24,
    );
    final String tooltip = saved
        ? CatalogStrings.wishlistRemoveTooltip
        : CatalogStrings.wishlistAddTooltip;

    if (!compact) {
      return IconButton(
        onPressed: () => _onTap(context, ref),
        icon: icon,
        tooltip: tooltip,
      );
    }

    return Semantics(
      button: true,
      label: tooltip,
      child: Material(
        color: theme.colorScheme.surface.withValues(alpha: 0.92),
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: () => _onTap(context, ref),
          child: Padding(padding: const EdgeInsets.all(6), child: icon),
        ),
      ),
    );
  }
}
