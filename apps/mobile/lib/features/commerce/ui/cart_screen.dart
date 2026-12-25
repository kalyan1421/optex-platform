import 'dart:convert';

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
import '../../account/state/wishlist_providers.dart';
import '../../catalog/domain/lens_option.dart';
import '../../catalog/domain/product.dart';
import '../../catalog/state/catalog_providers.dart';
import '../../catalog/state/lens_providers.dart';
import '../../catalog/ui/lens_flow/lens_flow.dart';
import '../../ui_kit/ui_kit.dart';
import '../domain/cart.dart';
import '../domain/checkout_draft.dart';
import '../domain/customer_error_copy.dart';
import '../domain/delivery_options.dart';
import '../domain/delivery_promise.dart';
import '../state/cart_providers.dart';
import '../state/checkout_providers.dart';
import '../state/payment_providers.dart';
import 'widgets/cart_line_tile.dart';
import 'widgets/change_lenses_sheet.dart';
import 'widgets/delivery_choice.dart';
import 'widgets/delivery_promise_card.dart';
import 'widgets/money_summary.dart';
import 'widgets/promo_applied_dialog.dart';
import 'widgets/promo_field.dart';
import 'widgets/remove_line_sheet.dart';
import 'widgets/selectable_card.dart';

/// The bag (S15).
///
/// Everything on screen that is money is the server's: the lines, the
/// quantities it allowed, and every figure in the bill. The client decides
/// only what to show while a request is in flight and what to say about it.
class CartScreen extends ConsumerWidget {
  const CartScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<Cart> cartAsync = ref.watch(cartControllerProvider);
    final int count = cartAsync.value?.itemCount ?? 0;

    return Scaffold(
      appBar: AppBar(
        leading: IconButton(
          tooltip: 'Back',
          icon: const Icon(AppIcons.back),
          onPressed: () =>
              context.canPop() ? context.pop() : context.go(Routes.home),
        ),
        title: Text(count == 0 ? 'Your bag' : 'Your bag ($count)'),
      ),
      body: cartAsync.when(
        loading: () => const _BagSkeleton(),
        error: (Object error, StackTrace stack) => AppErrorView(
          error: error,
          onRetry: () => ref.read(cartControllerProvider.notifier).refresh(),
        ),
        data: (Cart cart) => cart.isEmpty
            ? AnimatedEmptyState(
                art: EmptyArt.cart,
                title: 'Your bag is empty',
                message:
                    'Frames you add will wait here until you are ready to '
                    'check out.',
                action: FilledButton.icon(
                  key: const Key('bag-browse-frames'),
                  onPressed: () => context.go(shopLocation(everything: true)),
                  icon: const Icon(AppIcons.eyeglasses),
                  label: const Text('Browse frames'),
                ),
              )
            : _BagBody(cart: cart),
      ),
      bottomNavigationBar: cartAsync.maybeWhen(
        data: (Cart cart) => cart.isEmpty ? null : _BagActionBar(cart: cart),
        orElse: () => null,
      ),
    );
  }
}

class _BagSkeleton extends StatelessWidget {
  const _BagSkeleton();

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Loading your bag',
    liveRegion: true,
    child: Shimmer(
      child: ListView(
        physics: const NeverScrollableScrollPhysics(),
        padding: const EdgeInsets.all(AppSpacing.md),
        children: const <Widget>[
          ShimmerCard(height: 84),
          SizedBox(height: AppSpacing.md),
          ShimmerCard(height: 180),
          SizedBox(height: AppSpacing.md),
          ShimmerCard(height: 180),
          SizedBox(height: AppSpacing.md),
          ShimmerCard(height: 140),
        ],
      ),
    ),
  );
}

class _BagBody extends ConsumerStatefulWidget {
  const _BagBody({required this.cart});

  final Cart cart;

  @override
  ConsumerState<_BagBody> createState() => _BagBodyState();
}

class _BagBodyState extends ConsumerState<_BagBody> {
  CartController get _cart => ref.read(cartControllerProvider.notifier);

  void _snack(String text, {SnackBarAction? action}) {
    ScaffoldMessenger.of(context)
      ..clearSnackBars()
      // `persist: false`: since Flutter 3.32 a snack bar with an action
      // stays until tapped, so "Removed … Undo" sat over the bag for good.
      ..showSnackBar(
        SnackBar(content: Text(text), action: action, persist: false),
      );
  }

  Future<void> _run(Future<CartActionResult> action) async {
    final CartActionResult result = await action;
    if (!mounted || result.succeeded) return;
    _snack(result.message ?? 'Something went wrong. Please try again.');
  }

  /// S15c: remove, or keep it for later on the wishlist.
  Future<void> _confirmRemove(CartLine line) async {
    final RemoveLineChoice? choice = await showRemoveLineSheet(context, line);
    if (!mounted || choice == null) return;
    switch (choice) {
      case RemoveLineChoice.remove:
        await _remove(line);
      case RemoveLineChoice.moveToWishlist:
        await _moveToWishlist(line);
    }
  }

  Future<void> _remove(CartLine line) async {
    final CartActionResult result = await _cart.removeLine(line.id);
    if (!mounted) return;
    if (!result.succeeded) {
      _snack(result.message ?? 'We could not remove that. Please try again.');
      return;
    }
    // Undo re-adds the same frame, quantity and lenses. Offered only when the
    // line can be rebuilt exactly; a retired lens option cannot.
    final Map<String, dynamic>? lens = line.lens?.selectionJson;
    final bool canUndo = line.lens == null || lens != null;
    _snack(
      'Removed ${line.product.name} from your bag.',
      action: canUndo
          ? SnackBarAction(
              key: const Key('bag-undo-remove'),
              label: 'Undo',
              onPressed: () => _run(
                _cart.addItem(
                  productId: line.productId,
                  quantity: line.quantity,
                  option: line.option,
                  lens: lens,
                ),
              ),
            )
          : null,
    );
  }

  Future<void> _moveToWishlist(CartLine line) async {
    try {
      await ref.read(wishlistProvider.notifier).add(line.productId);
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
      if (!mounted) return;
      _snack(
        '${customerErrorCopy(e)} ${line.product.name} is still in your bag.',
      );
      return;
    }
    final CartActionResult result = await _cart.removeLine(line.id);
    if (!mounted) return;
    if (!result.succeeded) {
      _snack(
        'Saved to your wishlist, but it is still in your bag: '
        '${result.message ?? 'please try removing it again.'}',
      );
      return;
    }
    _snack(
      'Moved ${line.product.name} to your wishlist.',
      action: SnackBarAction(
        label: 'View',
        onPressed: () => context.push(Routes.wishlist),
      ),
    );
  }

  /// Reopens the lens chooser on this line's current lenses and saves the
  /// new choice. The product is read through the catalog; if that fails the
  /// bag's own picker, which needs only the line, still works.
  Future<void> _changeLenses(CartLine line) async {
    final CartBusy busy = ref.read(cartBusyProvider.notifier);
    Product? product;
    LensChoice? initial;
    busy.start(line.id);
    try {
      if (line.product.slug.isNotEmpty) {
        product = await ref.read(
          productBySlugProvider(line.product.slug).future,
        );
        final List<LensOption> options = await ref.read(
          lensOptionsProvider.future,
        );
        initial = lensChoiceFromSummary(line.lens, options);
      }
    } on Object {
      product = null;
    } finally {
      busy.end(line.id);
    }
    if (!mounted) return;

    if (product == null) {
      final String? done = await showChangeLensesSheet(context, line);
      if (done != null && mounted) _snack(done);
      return;
    }

    final LensChoice? choice = await showLensFlow(
      context,
      product: product,
      initial: initial,
    );
    if (choice == null || !mounted) return;
    if (initial != null &&
        jsonEncode(initial.toJson()) == jsonEncode(choice.toJson())) {
      return;
    }
    final CartActionResult result = await _cart.updateLens(
      line.id,
      choice.toJson(),
    );
    if (!mounted) return;
    _snack(
      result.succeeded
          ? 'Lenses updated.'
          : (result.message ?? 'We could not change the lenses.'),
    );
  }

  Future<String?> _applyPromo(String code) async {
    final CartActionResult result = await _cart.applyPromo(code);
    if (!result.succeeded) return result.message;
    if (!mounted) return null;
    final Cart? now = ref.read(cartControllerProvider).value;
    await showPromoAppliedDialog(
      context,
      code: now?.promo?.code ?? code.trim().toUpperCase(),
      savingKes: now?.discountKes ?? 0,
    );
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final Cart cart = widget.cart;
    final ThemeData theme = Theme.of(context);
    final Set<String> busy = ref.watch(cartBusyProvider);
    final String? stockRejection = ref.watch(
      checkoutControllerProvider.select((CheckoutState s) => s.stockRejection),
    );
    final bool promoCodesOn =
        ref.watch(paymentsConfigProvider).value?.promoCodes ?? false;
    final DeliveryOptions options =
        ref.watch(deliveryOptionsProvider).value ?? DeliveryOptions.none;
    final CheckoutState checkout = ref.watch(checkoutControllerProvider);
    final SavedAddress? address = chosenSavedAddress(
      checkout,
      ref.watch(savedAddressesProvider).ownValue ?? const <SavedAddress>[],
      lastUsedId: ref.watch(lastUsedAddressIdProvider).value,
    );
    final DeliveryPromise promise = deliveryPromise(
      quote: cart.delivery,
      options: options,
      subtotalKes: cart.subtotalKes,
      county: address?.shipping.county,
    );

    int entrance = 0;
    return RefreshIndicator(
      onRefresh: () => _cart.refresh(),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.md,
          AppSpacing.sm,
          AppSpacing.md,
          AppSpacing.xl,
        ),
        children: <Widget>[
          // Carried over from a checkout that `place_order` rejected on stock.
          // It names the item and the shortfall, so it belongs here, next to
          // the line the customer has to change.
          if (stockRejection != null) ...<Widget>[
            _StockRejectionBanner(
              message: stockRejection,
              onDismiss: () =>
                  ref.read(checkoutControllerProvider.notifier).clearMessages(),
            ),
            const SizedBox(height: AppSpacing.md),
          ],
          FadeSlideIn(
            index: entrance++,
            child: DeliveryPromiseCard(promise: promise),
          ),
          const SizedBox(height: AppSpacing.md),
          for (final CartLine line in cart.lines) ...<Widget>[
            FadeSlideIn(
              key: ValueKey<String>('enter-${line.id}'),
              index: entrance++,
              child: CartLineTile(
                line: line,
                busy: busy.contains(line.id),
                onQuantityChanged: (int quantity) => quantity <= 0
                    ? _confirmRemove(line)
                    : _run(_cart.setQuantity(line.id, quantity)),
                onRemove: () => _confirmRemove(line),
                onChangeLenses: () => _changeLenses(line),
              ),
            ),
            const SizedBox(height: AppSpacing.md),
          ],
          // No promotions at launch: the field shows only when the server's
          // payments config says promo codes are on (PROMO_CODES_ENABLED).
          if (promoCodesOn) ...<Widget>[
            const _Heading('Offers'),
            PromoField(
              promo: cart.promo,
              onApply: _applyPromo,
              onClear: () => _run(_cart.clearPromo()),
            ),
            const SizedBox(height: AppSpacing.md),
          ],
          const _Heading('Bill details'),
          OutlineCard(
            key: const Key('bag-bill'),
            child: MoneySummary(
              rows: cart.summaryRows,
              footnote:
                  'Delivery is added at checkout, once you choose how to get '
                  'your order. Collecting from a branch is free.',
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          Row(
            children: <Widget>[
              Icon(
                AppIcons.shield,
                size: 16,
                color: theme.colorScheme.onSurfaceVariant,
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Text(
                  'Pay by M-Pesa, card, or cash on delivery where offered.',
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _Heading extends StatelessWidget {
  const _Heading(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: AppSpacing.sm, bottom: AppSpacing.sm),
    child: Text(
      text,
      style: Theme.of(context).textTheme.titleMedium
          ?.copyWith(fontWeight: FontWeight.w700),
    ),
  );
}

class _StockRejectionBanner extends StatelessWidget {
  const _StockRejectionBanner({required this.message, required this.onDismiss});

  final String message;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Container(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.sm,
        AppSpacing.xs,
        AppSpacing.sm,
      ),
      decoration: BoxDecoration(
        color: theme.colorScheme.errorContainer,
        borderRadius: BorderRadius.circular(AppRadius.md),
      ),
      child: Row(
        children: <Widget>[
          Icon(AppIcons.warning, color: theme.colorScheme.onErrorContainer),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Text(
              message,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: theme.colorScheme.onErrorContainer,
              ),
            ),
          ),
          IconButton(
            onPressed: onDismiss,
            icon: const Icon(AppIcons.close, size: 18),
            tooltip: 'Dismiss',
            color: theme.colorScheme.onErrorContainer,
          ),
        ],
      ),
    );
  }
}

/// The sticky bar: how the order will reach the customer (tap to change),
/// then the bag total and Checkout.
class _BagActionBar extends ConsumerWidget {
  const _BagActionBar({required this.cart});

  final Cart cart;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final CheckoutState checkout = ref.watch(checkoutControllerProvider);
    final DeliveryChoiceSummary summary = deliveryChoiceSummary(
      checkout: checkout,
      saved:
          ref.watch(savedAddressesProvider).ownValue ?? const <SavedAddress>[],
      lastUsedId: ref.watch(lastUsedAddressIdProvider).value,
      options: ref.watch(deliveryOptionsProvider).value ?? DeliveryOptions.none,
    );

    return StickyActionBar(
      summary: _DeliveryRow(
        summary: summary,
        onTap: checkout.isLocked
            ? null
            : () => showDeliveryChoiceSheet(context),
      ),
      secondaryIsButton: false,
      secondary: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            '${cart.itemCount} ${cart.itemCount == 1 ? 'item' : 'items'} · '
            'before delivery',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: AlignmentDirectional.centerStart,
            child: Text(
              // The server's total for the bag. Delivery is not in it —
              // `place_order` adds that, and checkout shows it.
              formatKes(cart.totalKes),
              key: const Key('bag-total'),
              style: theme.textTheme.titleLarge?.copyWith(
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
      ),
      primary: FilledButton(
        key: const Key('bag-checkout'),
        onPressed: () => context.push(Routes.checkout),
        child: const Text('Checkout'),
      ),
    );
  }
}

class _DeliveryRow extends StatelessWidget {
  const _DeliveryRow({required this.summary, required this.onTap});

  final DeliveryChoiceSummary summary;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    return Material(
      key: const Key('bag-delivery-row'),
      color: scheme.surfaceContainerHighest.withValues(alpha: 0.5),
      borderRadius: BorderRadius.circular(AppRadius.md),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.sm + AppSpacing.xs,
            vertical: AppSpacing.sm,
          ),
          child: Row(
            children: <Widget>[
              Icon(summary.icon, size: 20, color: scheme.primary),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Text.rich(
                  TextSpan(
                    children: <InlineSpan>[
                      TextSpan(
                        text: '${summary.label}  ',
                        style: TextStyle(color: scheme.onSurfaceVariant),
                      ),
                      TextSpan(
                        text: summary.value,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ],
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodyMedium,
                ),
              ),
              if (onTap != null) ...<Widget>[
                const SizedBox(width: AppSpacing.sm),
                Text(
                  'Change',
                  style: theme.textTheme.labelLarge?.copyWith(
                    color: scheme.primary,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
