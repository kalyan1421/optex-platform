import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../../../core/models/money.dart';
import '../../../../core/network/api_exception.dart';
import '../../../../core/router/routes.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../commerce/state/checkout_providers.dart';
import '../../../commerce/state/payment_providers.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/order.dart';

/// "Pay by 14:30" — the deadline line for an unpaid order (contract C5).
String payByLabel(DateTime expiresAt, {DateTime? now}) {
  final DateTime current = now ?? DateTime.now();
  final DateTime local = expiresAt.toLocal();
  final bool sameDay =
      local.year == current.year &&
      local.month == current.month &&
      local.day == current.day;
  final String when = sameDay
      ? DateFormat.Hm().format(local)
      : DateFormat('d MMM, HH:mm').format(local);
  return 'Pay by $when or it will be cancelled automatically';
}

/// The payment situation of an order that is not settled yet: an unpaid
/// online order with its deadline and a "Pay now" action, or a cash-on-delivery
/// order with the amount to have ready. Renders nothing otherwise.
class PendingPaymentCard extends ConsumerStatefulWidget {
  const PendingPaymentCard({
    super.key,
    required this.order,
    this.compact = false,
  });

  final OrderSummary order;

  /// The history list's version: the deadline and the button on one tinted
  /// band, without the cash-on-delivery block (the card already says that).
  final bool compact;

  @override
  ConsumerState<PendingPaymentCard> createState() => _PendingPaymentCardState();
}

class _PendingPaymentCardState extends ConsumerState<PendingPaymentCard> {
  bool _busy = false;

  Future<void> _payNow() async {
    setState(() => _busy = true);
    try {
      final bool payable = await ref
          .read(checkoutControllerProvider.notifier)
          .resumeOrder(widget.order.id);
      if (!mounted) return;
      if (payable) {
        await context.push(Routes.checkout);
      } else {
        _snack('This order can no longer be paid for. Pull down to refresh.');
      }
    } on ApiException catch (e) {
      _snack(paymentErrorCopy(e) ?? e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _snack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final OrderSummary order = widget.order;

    if (order.isCashOnDelivery &&
        order.paymentStatus != 'paid' &&
        !order.isCancelled) {
      if (widget.compact) return const SizedBox.shrink();
      final bool pickup = order is OrderDetail && order.branchPickup != null;
      return _Shell(
        tone: AppColors.info,
        icon: PhosphorIconsRegular.money,
        title: pickup
            ? 'Pay ${formatKes(order.totalKes)} when you collect'
            : 'Pay ${formatKes(order.totalKes)} on delivery',
        detail: pickup
            ? 'Pay at the branch counter when you pick up your order.'
            : 'Cash on delivery — have the amount ready when your order '
                  'arrives.',
      );
    }

    if (!order.canPayNow()) return const SizedBox.shrink();

    return _Shell(
      tone: AppColors.warning,
      icon: PhosphorIconsRegular.hourglassMedium,
      compact: widget.compact,
      title: widget.compact ? 'Not paid yet' : 'Waiting for your payment',
      detail: order.expiresAt == null
          ? 'This order is not paid yet.'
          : payByLabel(order.expiresAt!),
      action: FilledButton(
        key: const Key('order-pay-now'),
        onPressed: _busy ? null : _payNow,
        child: _busy
            ? SizedBox(
                height: 18,
                width: 18,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: theme.colorScheme.onPrimary,
                ),
              )
            : Text('Pay ${formatKes(order.totalKes)} now'),
      ),
    );
  }
}

class _Shell extends StatelessWidget {
  const _Shell({
    required this.tone,
    required this.icon,
    required this.title,
    required this.detail,
    this.action,
    this.compact = false,
  });

  final Color tone;
  final IconData icon;
  final String title;
  final String detail;
  final Widget? action;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Container(
      padding: EdgeInsets.all(
        compact ? AppSpacing.sm + AppSpacing.xs : AppSpacing.md,
      ),
      decoration: BoxDecoration(
        color: tone.withValues(alpha: 0.08),
        border: Border.all(color: tone.withValues(alpha: 0.3)),
        borderRadius: BorderRadius.circular(AppRadius.md),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(icon, color: tone, size: 20),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Text(
                  title,
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            detail,
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          if (action != null) ...<Widget>[
            const SizedBox(height: AppSpacing.sm),
            action!,
          ],
        ],
      ),
    );
  }
}
