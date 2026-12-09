import 'package:flutter/material.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/delivery_promise.dart';
import 'selectable_card.dart';

/// The bag's delivery promise: the fee or "free", progress to free delivery,
/// same-day while it is still open today, and free collection.
class DeliveryPromiseCard extends StatelessWidget {
  const DeliveryPromiseCard({super.key, required this.promise});

  final DeliveryPromise promise;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    final double? progress = promise.progress;

    return OutlineCard(
      key: const Key('delivery-promise'),
      color: scheme.primary.withValues(alpha: 0.04),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(AppIcons.delivery, color: scheme.primary),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Text(
                  promise.headline,
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
          if (promise.progressMessage != null) ...<Widget>[
            const SizedBox(height: AppSpacing.sm),
            Text(promise.progressMessage!, style: theme.textTheme.bodySmall),
            if (progress != null) ...<Widget>[
              const SizedBox(height: AppSpacing.xs),
              ClipRRect(
                borderRadius: BorderRadius.circular(AppRadius.pill),
                child: TweenAnimationBuilder<double>(
                  tween: Tween<double>(end: progress),
                  duration: MediaQuery.disableAnimationsOf(context)
                      ? Duration.zero
                      : AppMotion.slow,
                  curve: AppMotion.enter,
                  builder: (BuildContext context, double v, _) =>
                      LinearProgressIndicator(
                        value: v,
                        minHeight: 6,
                        semanticsLabel: 'Progress to free delivery',
                      ),
                ),
              ),
            ],
          ],
          for (final String note in promise.notes) ...<Widget>[
            const SizedBox(height: AppSpacing.sm),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: Icon(
                    note.startsWith('Same-day')
                        ? AppIcons.clock
                        : note.startsWith('Or collect')
                        ? AppIcons.branches
                        : AppIcons.info,
                    size: 16,
                    color: scheme.onSurfaceVariant,
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: Text(
                    note,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: scheme.onSurfaceVariant,
                    ),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
