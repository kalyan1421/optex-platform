import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/network/api_exception.dart';
import '../../../../core/providers.dart';
import '../../../../core/router/routes.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../catalog_strings.dart';
import '../../domain/product.dart';
import '../../state/add_to_cart.dart';

/// Builds the intent for a product. Kept in one place so every button that
/// adds this frame describes the same tap the same way.
AddToCartIntent intentFor(
  Product product, {
  int quantity = 1,
  Map<String, dynamic>? lens,
}) => AddToCartIntent(
  productId: product.id,
  slug: product.slug,
  name: product.name,
  priceKes: product.priceKes,
  quantity: quantity,
  imageUrl: product.primaryImageUrl,
  lens: lens,
);

/// Runs the commerce slice's handler (wired in `main.dart`) and says whether
/// the item is now in the bag.
///
/// False when the build has no cart, when the server refused (its message is
/// shown), and when the customer was signed out — the handler then parks
/// the intent and opens sign-in, and the item is added after they sign in,
/// not now, so "Added to your bag" would be untrue.
Future<bool> addToBag(
  BuildContext context,
  WidgetRef ref,
  AddToCartIntent intent,
) async {
  final AddToCartHandler? handler = ref.read(addToCartHandlerProvider);
  final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);

  if (handler == null) {
    messenger.showSnackBar(
      const SnackBar(content: Text(CatalogStrings.cartNotWired)),
    );
    return false;
  }

  final bool signedIn = ref.read(authControllerProvider).isAuthenticated;
  try {
    await handler(intent);
  } catch (error, stack) {
    final ApiException e = ApiException.from(error, stack);
    // `message` is server-written and customer-safe (see `ApiException`).
    messenger.showSnackBar(SnackBar(content: Text(e.message)));
    return false;
  }
  return signedIn;
}

/// [addToBag] without the answer, for callers that only need the side
/// effects.
Future<void> performAddToCart(
  BuildContext context,
  WidgetRef ref,
  AddToCartIntent intent,
) async {
  await addToBag(context, ref, intent);
}

/// "Added to your bag" with Keep browsing / View bag.
Future<void> confirmAdded(BuildContext context, String message) async {
  final bool viewBag = await showChoiceSheet(
    context,
    title: CatalogStrings.addedTitle,
    message: message,
    secondaryLabel: CatalogStrings.keepBrowsing,
    primaryLabel: CatalogStrings.viewBag,
    icon: AppIcons.checkCircle,
  );
  if (viewBag && context.mounted) unawaited(context.push<void>(Routes.cart));
}

/// Full-width add-to-bag, used where a single button is the whole story (the
/// try-on screen).
///
/// Disabled — not hidden — when the product is out of stock, so the reason
/// is legible next to it rather than the control silently vanishing.
class AddToCartButton extends ConsumerStatefulWidget {
  const AddToCartButton({
    super.key,
    required this.product,
    this.quantity = 1,
    this.lens,
    this.lensIncomplete = false,
    this.label,
  });

  final Product product;
  final int quantity;

  /// Lens choice for the cart's `lens` body; null = frame as sold.
  final Map<String, dynamic>? lens;

  /// A prescription lens with no prescription decision yet — blocks the add.
  final bool lensIncomplete;

  /// Overrides "Add to bag".
  final String? label;

  @override
  ConsumerState<AddToCartButton> createState() => _AddToCartButtonState();
}

class _AddToCartButtonState extends ConsumerState<AddToCartButton> {
  bool _busy = false;

  Future<void> _onPressed() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final bool added = await addToBag(
        context,
        ref,
        intentFor(widget.product, quantity: widget.quantity, lens: widget.lens),
      );
      if (added && mounted) {
        await confirmAdded(
          context,
          CatalogStrings.addedBody(widget.product.name),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final bool enabled =
        widget.product.isPurchasable && !_busy && !widget.lensIncomplete;

    return FilledButton.icon(
      onPressed: enabled ? _onPressed : null,
      icon: _busy
          ? const SizedBox(
              width: 18,
              height: 18,
              child: CircularProgressIndicator(strokeWidth: 2),
            )
          : const Icon(AppIcons.bag),
      label: Text(
        widget.product.isPurchasable
            ? (widget.label ?? CatalogStrings.addToCart)
            : CatalogStrings.outOfStock,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
      ),
    );
  }
}
