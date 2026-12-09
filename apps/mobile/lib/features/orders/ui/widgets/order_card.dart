import 'package:flutter/material.dart';

import '../../../../core/models/money.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/order.dart';
import 'order_chrome.dart';
import 'pending_payment_card.dart';

/// One order in the history list.
///
/// `GET /orders` returns the first line's first product image (`image`) and
/// each line's name, quantity and lens choice (`lines`), so the card shows a
/// real thumbnail, the lines and their lenses without a detail request per
/// row. Nothing else is fetched; nothing is invented to fill the space.
class OrderCard extends StatelessWidget {
  const OrderCard({
    super.key,
    required this.order,
    required this.onOpen,
    required this.onTrack,
  });

  final OrderSummary order;
  final VoidCallback onOpen;
  final VoidCallback onTrack;

  /// More lines than this collapse into "and 2 more".
  static const int _maxLines = 2;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final TextStyle? muted = theme.textTheme.bodySmall?.copyWith(
      color: theme.colorScheme.onSurfaceVariant,
    );
    final List<OrderSummaryLine> lines = order.lines;
    final int hidden = lines.length - _maxLines;
    final bool codDue =
        order.isCashOnDelivery &&
        order.paymentStatus != 'paid' &&
        order.paymentStatus != 'partially_refunded' &&
        !order.isCancelled;

    return PressScale(
      child: Material(
        color: theme.colorScheme.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.lg),
          side: BorderSide(color: theme.dividerColor),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onOpen,
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            order.orderNumber.isEmpty
                                ? 'Order'
                                : 'Order ${order.orderNumber}',
                            style: theme.textTheme.titleSmall?.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                          const SizedBox(height: 2),
                          Text(
                            '${formatOrderDate(order.createdAt)} · '
                            '${order.itemCount} '
                            '${order.itemCount == 1 ? 'item' : 'items'}',
                            style: muted,
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: AppSpacing.sm),
                    Text(
                      formatKes(order.totalKes),
                      style: theme.textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.sm + AppSpacing.xs),
                StatusStrip(status: order.status),
                const SizedBox(height: AppSpacing.sm + AppSpacing.xs),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    ProductThumb(
                      imageUrl: order.image,
                      size: 64,
                      badge: order.itemCount > 1 ? '${order.itemCount}' : null,
                    ),
                    const SizedBox(width: AppSpacing.md),
                    Expanded(
                      child: lines.isEmpty
                          ? Padding(
                              padding: const EdgeInsets.only(
                                top: AppSpacing.xs,
                              ),
                              child: Text(
                                order.itemCount == 1
                                    ? 'One item'
                                    : '${order.itemCount} items',
                                style: theme.textTheme.bodyMedium,
                              ),
                            )
                          : Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: <Widget>[
                                for (final OrderSummaryLine line in lines.take(
                                  _maxLines,
                                ))
                                  _LineSummary(line: line),
                                if (hidden > 0)
                                  Text('and $hidden more', style: muted),
                              ],
                            ),
                    ),
                  ],
                ),
                if (order.hasRefund) ...<Widget>[
                  const SizedBox(height: AppSpacing.sm),
                  MetaLine(
                    key: const Key('order-card-refunded'),
                    icon: PhosphorIconsRegular.arrowCounterClockwise,
                    text: 'Refunded ${formatKes(order.refundedKes)}',
                    color: AppColors.info,
                    bold: true,
                  ),
                ],
                // Contract C8: an unpaid COD order is not "awaiting payment" —
                // say what is due on delivery instead.
                if (codDue) ...<Widget>[
                  const SizedBox(height: AppSpacing.sm),
                  MetaLine(
                    key: const Key('order-card-cod-due'),
                    icon: PhosphorIconsRegular.money,
                    // The list response has no shipping block, so this
                    // wording fits both delivery and branch collection.
                    text: 'Pay ${formatKes(order.totalKes)} when you get it',
                    color: AppColors.info,
                    bold: true,
                  ),
                ],
                if (order.canPayNow()) ...<Widget>[
                  const SizedBox(height: AppSpacing.sm + AppSpacing.xs),
                  PendingPaymentCard(order: order, compact: true),
                ],
                const SizedBox(height: AppSpacing.sm),
                const Divider(height: 1),
                Row(
                  children: <Widget>[
                    Expanded(
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: PaymentStatusChip(
                          paymentStatus: order.paymentStatus,
                          dense: true,
                        ),
                      ),
                    ),
                    TextButton.icon(
                      onPressed: onTrack,
                      icon: const Icon(PhosphorIconsRegular.path, size: 18),
                      label: const Text('Track'),
                    ),
                    Icon(
                      AppIcons.chevronRight,
                      size: 18,
                      color: theme.colorScheme.outline,
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// "Aviator ×2" and, when it had lenses, a chip naming them.
class _LineSummary extends StatelessWidget {
  const _LineSummary({required this.line});

  final OrderSummaryLine line;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.xs + 2),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            line.quantity > 1 ? '${line.name} ×${line.quantity}' : line.name,
            style: theme.textTheme.bodyMedium?.copyWith(
              fontWeight: FontWeight.w600,
            ),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          if (line.lens != null) ...<Widget>[
            const SizedBox(height: 3),
            LensChip(
              key: const Key('order-card-lens'),
              label: lensNames(line.lens!),
            ),
          ],
        ],
      ),
    );
  }
}
