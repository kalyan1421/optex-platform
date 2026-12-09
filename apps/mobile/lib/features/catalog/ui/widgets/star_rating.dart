import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../catalog_strings.dart';

/// `rating_avg` / `rating_count` rendered as stars (migration `0024`).
///
/// A product with no approved reviews shows "No reviews yet", never zero
/// stars — `rating_avg` is null in that case, and drawing five empty stars
/// would read as a terrible score rather than an absent one.
class StarRating extends StatelessWidget {
  const StarRating({
    super.key,
    required this.average,
    required this.count,
    this.size = 16,
    this.showCount = true,
  });

  final double? average;
  final int count;
  final double size;
  final bool showCount;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final double? value = average;

    if (value == null || count <= 0) {
      return Text(
        CatalogStrings.noReviewsYet,
        style: theme.textTheme.bodySmall?.copyWith(
          color: theme.colorScheme.onSurfaceVariant,
        ),
      );
    }

    return Semantics(
      label: CatalogStrings.ratingLabel(value, count),
      excludeSemantics: true,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Stars(value: value, size: size),
          if (showCount) ...<Widget>[
            const SizedBox(width: AppSpacing.xs),
            Flexible(
              child: Text(
                '${value.toStringAsFixed(1)} · '
                '${CatalogStrings.reviewCount(count)}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// Five stars filled to [value] (0–5), in halves.
class Stars extends StatelessWidget {
  const Stars({super.key, required this.value, this.size = 16});

  final double value;
  final double size;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: <Widget>[
      for (int i = 1; i <= 5; i++)
        Icon(
          value >= i
              ? AppIcons.star
              : (value >= i - 0.5
                    ? PhosphorIconsFill.starHalf
                    : PhosphorIconsRegular.star),
          size: size,
          color: AppColors.warning,
        ),
    ],
  );
}

/// The compact score for a card photo: "4.5 ★ (12)". Renders nothing when
/// the product has no approved reviews — a card does not need to say so.
class RatingChip extends StatelessWidget {
  const RatingChip({super.key, required this.average, required this.count});

  final double? average;
  final int count;

  @override
  Widget build(BuildContext context) {
    final double? value = average;
    if (value == null || count <= 0) return const SizedBox.shrink();
    final ThemeData theme = Theme.of(context);
    return Semantics(
      label: CatalogStrings.ratingLabel(value, count),
      excludeSemantics: true,
      child: Container(
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.sm - 2,
          vertical: 2,
        ),
        decoration: BoxDecoration(
          color: theme.colorScheme.surface.withValues(alpha: 0.94),
          borderRadius: BorderRadius.circular(AppRadius.pill),
          border: Border.all(color: theme.dividerColor),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Text(
              value.toStringAsFixed(1),
              style: theme.textTheme.labelSmall?.copyWith(
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(width: 2),
            const Icon(AppIcons.star, size: 11, color: AppColors.warning),
            const SizedBox(width: AppSpacing.xs),
            Text(
              '$count',
              style: theme.textTheme.labelSmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
