import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/network/api_exception.dart';
import '../../../../core/router/routes.dart';
import '../../../../core/widgets/app_messenger.dart';
import '../../../commerce/state/cart_providers.dart';
import '../../domain/reorder.dart';
import '../../state/orders_providers.dart';
import '../../../commerce/domain/customer_error_copy.dart';
import '../../../ui_kit/ui_kit.dart';

/// "Buy again" (SPEC-06 R10).
///
/// Asks the API to put the order's still-available lines — same lens option —
/// back in the cart. What could not be added (discontinued, out of stock, or
/// only partly in stock) is named in the snackbar. The cart is re-fetched so
/// the badge and cart tab reflect the new lines, and the customer is taken to
/// the cart only when something actually went in.
class BuyAgainButton extends ConsumerStatefulWidget {
  const BuyAgainButton({super.key, required this.orderId});

  final String orderId;

  @override
  ConsumerState<BuyAgainButton> createState() => _BuyAgainButtonState();
}

class _BuyAgainButtonState extends ConsumerState<BuyAgainButton> {
  bool _busy = false;

  Future<void> _reorder() async {
    setState(() => _busy = true);
    try {
      final ReorderResult result = await ref
          .read(cartRequestIdsProvider)
          .send(
            'reorder:${widget.orderId}',
            (String requestId) => ref
                .read(ordersRepositoryProvider)
                .reorder(widget.orderId, requestId: requestId),
            // A server that does not say so: taken as still there.
            isDone: (ReorderResult r) => r.repeatInCart ?? true,
          );
      unawaited(ref.read(cartControllerProvider.notifier).refresh());
      showAppMessage(result.summary, isError: result.added == 0);
      if (!mounted) return;
      // Pushed, so back returns to the order.
      if (result.added > 0) unawaited(context.push(Routes.cart));
    } on ApiException catch (e) {
      // Nobody heard whether they were added, so look.
      if (e.outcomeUnknown) {
        unawaited(ref.read(cartControllerProvider.notifier).refresh());
      }
      showAppMessage(addErrorCopy(e), isError: true);
    } catch (_) {
      showAppMessage(
        'We could not add these items to your cart. Please try again.',
        isError: true,
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return OutlinedButton.icon(
      onPressed: _busy ? null : _reorder,
      icon: _busy
          ? const SizedBox.square(
              dimension: 18,
              child: CircularProgressIndicator(strokeWidth: 2),
            )
          : const Icon(AppIcons.returns),
      label: Text(_busy ? 'Adding to cart…' : 'Buy again'),
    );
  }
}
