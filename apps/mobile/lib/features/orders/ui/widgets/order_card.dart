import 'package:flutter/material.dart';

import '../../../../core/models/money.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../domain/order.dart';
import 'order_chrome.dart';
import 'pending_payment_card.dart';

/// One row of order history.
///
/// SPEC-11 P0-5: `GET /orders` returns the first line's first product image
/// (`image`) and each line's lens choice (`lines`), so the tile shows a real
/// thumbnail with the item count over it, and the lenses per line, without a
/// detail request per row.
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

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);

    return Card(
      child: InkWell(
        onTap: onOpen,
        borderRadius: BorderRadius.circular(12),
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  ProductThumb(
                    imageUrl: order.image,
                    badge: order.itemCount > 0 ? '${order.itemCount}' : null,
                  ),
                  const SizedBox(width: AppSpacing.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            Expanded(
                              child: Text(
                                order.orderNumber.isEmpty
                                    ? 'Order'
                                    : order.orderNumber,
                                style: theme.textTheme.titleSmall?.copyWith(
                                  fontWeight: FontWeight.w700,
                                ),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            const SizedBox(width: AppSpacing.sm),
                            Text(
                              formatKes(order.totalKes),
                              style: theme.textTheme.titleSmall?.copyWith(
                                fontWeight: FontWeight.w700,
                                color: theme.colorScheme.primary,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: AppSpacing.xs),
                        Text(
                          '${formatOrderDate(order.createdAt)} · '
                          '${order.itemCount} ${order.itemCount == 1 ? 'item' : 'items'}',
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: theme.colorScheme.outline,
                          ),
                        ),
                        for (final OrderSummaryLine line in order.lines)
                          if (line.lens != null)
                            Padding(
                              padding: const EdgeInsets.only(
                                top: AppSpacing.xs,
                              ),
                              child: Text(
                                '${line.name}: ${line.lens!.title}',
                                key: const Key('order-card-lens'),
                                style: theme.textTheme.bodySmall,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                        const SizedBox(height: AppSpacing.sm),
                        Wrap(
                          spacing: AppSpacing.sm,
                          runSpacing: AppSpacing.xs,
                          children: <Widget>[
                            OrderStatusChip(status: order.status, dense: true),
                            PaymentStatusChip(
                              paymentStatus: order.paymentStatus,
                              dense: true,
                            ),
                          ],
                        ),
                        if (order.hasRefund) ...<Widget>[
                          const SizedBox(height: AppSpacing.xs),
                          Text(
                            'Refunded ${formatKes(order.refundedKes)}',
                            key: const Key('order-card-refunded'),
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: AppColors.info,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                        // Contract C8: an unpaid COD order is not "awaiting
                        // payment" — say what is due on delivery instead.
                        if (order.isCashOnDelivery &&
                            order.paymentStatus != 'paid' &&
                            order.paymentStatus != 'partially_refunded' &&
                            !order.isCancelled) ...<Widget>[
                          const SizedBox(height: AppSpacing.xs),
                          Text(
                            'Pay ${formatKes(order.totalKes)} on delivery',
                            key: const Key('order-card-cod-due'),
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: AppColors.info,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                        if (order.canPayNow() &&
                            order.expiresAt != null) ...<Widget>[
                          const SizedBox(height: AppSpacing.xs),
                          Text(
                            payByLabel(order.expiresAt!),
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: AppColors.warning,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.sm),
              Row(
                children: <Widget>[
                  if (order.discountKes > 0)
                    Expanded(
                      child: Text(
                        'Discount ${formatKes(order.discountKes)}',
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.outline,
                        ),
                      ),
                    )
                  else
                    const Spacer(),
                  TextButton.icon(
                    onPressed: onTrack,
                    icon: const Icon(Icons.timeline_rounded, size: 18),
                    label: const Text('Track'),
                  ),
                  const SizedBox(width: AppSpacing.xs),
                  Icon(
                    Icons.chevron_right_rounded,
                    color: theme.colorScheme.outline,
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
