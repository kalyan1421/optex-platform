import 'package:flutter/material.dart';

import '../../../../core/models/money.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/lens_summary.dart';

/// The server's delivery quote: fee (or free), progress to free delivery and
/// the Nairobi same-day note. Shown on the cart and at checkout. Nothing here
/// adds the fee to a total — `place_order` does that.
class DeliveryQuoteCard extends StatelessWidget {
  const DeliveryQuoteCard({
    super.key,
    required this.quote,
    this.pickup = false,
  });

  final DeliveryQuote quote;

  /// Branch pickup chosen: always free.
  final bool pickup;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final num fee = pickup ? 0 : quote.deliveryFeeKes;
    final String? progress = pickup ? null : quote.progressMessage;

    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: theme.colorScheme.surfaceContainerHighest.withValues(alpha: 0.4),
        borderRadius: BorderRadius.circular(AppRadius.lg),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: <Widget>[
              Text(
                pickup ? 'Branch collection' : 'Delivery',
                style: theme.textTheme.bodyMedium,
              ),
              Text(
                fee == 0 ? 'Free' : formatKes(fee),
                style: theme.textTheme.bodyMedium?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
          if (progress != null) ...<Widget>[
            const SizedBox(height: AppSpacing.sm),
            Text(progress, style: theme.textTheme.bodySmall),
            const SizedBox(height: AppSpacing.xs),
            ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: LinearProgressIndicator(
                value: quote.progress,
                minHeight: 6,
                semanticsLabel: 'Progress to free delivery',
              ),
            ),
          ],
          if (!pickup && quote.nairobiSameDay) ...<Widget>[
            const SizedBox(height: AppSpacing.sm),
            Text(
              'Same-day delivery available within Nairobi.',
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.outline,
              ),
            ),
          ],
        ],
      ),
    );
  }
}
