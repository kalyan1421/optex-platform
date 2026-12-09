import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../../../core/network/api_exception.dart';
import '../../../../core/providers.dart';
import '../../../../core/router/routes.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../catalog_strings.dart';
import '../../domain/product.dart';
import '../../domain/rating_histogram.dart';
import '../../domain/review.dart';
import '../../state/catalog_providers.dart';
import 'async_section.dart';
import 'catalog_sizes.dart';
import 'star_rating.dart';

/// Approved reviews for one product, plus the "Write a review" entry point.
///
/// The API lets any signed-in customer post (once per product) and marks the
/// review `verified_purchase` itself, holding every new review for
/// moderation. It has no eligibility endpoint, so the button is offered to
/// signed-in customers and the server's answer — including the 409 for a
/// second review — is shown verbatim.
class ProductReviewsSection extends ConsumerWidget {
  const ProductReviewsSection({super.key, required this.product});

  final Product product;

  /// How many reviews to render inline. The rest are a tap away in a sheet.
  static const int _inline = 3;

  Future<void> _write(BuildContext context, WidgetRef ref) async {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      final String from = Uri.encodeComponent(Routes.productOf(product.slug));
      context.push('${Routes.login}?from=$from');
      return;
    }
    await showModalBottomSheet<void>(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (BuildContext context) => _WriteReviewSheet(product: product),
    );
  }

  void _showAll(BuildContext context, ProductReviews data) {
    showOptexSheet<void>(
      context,
      title: CatalogStrings.reviews,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          for (final ProductReview review in data.reviews)
            _ReviewTile(review: review),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<ProductReviews> reviews = ref.watch(
      productReviewsProvider(product.id),
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        SectionTitle(
          title: CatalogStrings.reviews,
          actionLabel: CatalogStrings.writeReview,
          onAction: () => _write(context, ref),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
          child: reviews.when(
            loading: () => const Shimmer(
              child: Column(
                children: <Widget>[
                  ShimmerBox(height: 96, radius: AppRadius.lg),
                  SizedBox(height: AppSpacing.md),
                  ShimmerBox(height: 14),
                  SizedBox(height: AppSpacing.xs),
                  ShimmerBox(height: 14),
                ],
              ),
            ),
            error: (Object error, StackTrace _) => InlineSectionError(
              error: error is ApiException
                  ? error
                  : const ApiException(
                      message: CatalogStrings.reviewsLoadFailed,
                    ),
              onRetry: () => ref.invalidate(productReviewsProvider(product.id)),
            ),
            data: (ProductReviews data) =>
                data.count == 0 && data.reviews.isEmpty
                ? const _NoReviews()
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      _Summary(data: data),
                      const SizedBox(height: AppSpacing.sm),
                      for (final ProductReview review in data.reviews.take(
                        _inline,
                      ))
                        _ReviewTile(review: review),
                      if (data.reviews.length > _inline)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: TextButton(
                            onPressed: () => _showAll(context, data),
                            child: Text(
                              CatalogStrings.seeAllReviews(data.reviews.length),
                            ),
                          ),
                        ),
                    ],
                  ),
          ),
        ),
      ],
    );
  }
}

/// The average, the count, and a 5-to-1 bar for each star rating — counted
/// from the reviews the API returned, never estimated from the average.
class _Summary extends StatelessWidget {
  const _Summary({required this.data});

  final ProductReviews data;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final RatingHistogram histogram = RatingHistogram.from(data.reviews);
    final double? average = data.averageRating;

    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: theme.colorScheme.surfaceContainerLow,
        borderRadius: BorderRadius.circular(AppRadius.lg),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Flexible(
                flex: 2,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      average == null ? '–' : average.toStringAsFixed(1),
                      style: theme.textTheme.displaySmall?.copyWith(
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    if (average != null) Stars(value: average, size: 14),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      CatalogStrings.basedOn(data.count),
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: AppSpacing.md),
              if (!histogram.isEmpty)
                Expanded(
                  flex: 3,
                  child: Column(
                    children: <Widget>[
                      for (int stars = 5; stars >= 1; stars--)
                        _Bar(
                          stars: stars,
                          count: histogram.countFor(stars),
                          share: histogram.shareFor(stars),
                        ),
                    ],
                  ),
                ),
            ],
          ),
          if (!histogram.isEmpty && histogram.sampleSize < data.count)
            Padding(
              padding: const EdgeInsets.only(top: AppSpacing.sm),
              child: Text(
                CatalogStrings.histogramSample(histogram.sampleSize),
                style: theme.textTheme.labelSmall?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _Bar extends StatelessWidget {
  const _Bar({required this.stars, required this.count, required this.share});

  final int stars;
  final int count;
  final double share;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Semantics(
      container: true,
      label: CatalogStrings.starRow(stars, count),
      excludeSemantics: true,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(
          children: <Widget>[
            SizedBox(
              width: AppSpacing.md,
              child: Text('$stars', style: theme.textTheme.labelSmall),
            ),
            const Icon(AppIcons.star, size: 10, color: AppColors.warning),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(AppRadius.pill),
                child: TweenAnimationBuilder<double>(
                  tween: Tween<double>(begin: 0, end: share),
                  duration: MediaQuery.disableAnimationsOf(context)
                      ? Duration.zero
                      : AppMotion.slow,
                  curve: AppMotion.emphasized,
                  builder: (BuildContext context, double v, Widget? _) =>
                      LinearProgressIndicator(
                        value: v,
                        minHeight: CatalogSizes.histogramBar,
                        color: AppColors.warning,
                        backgroundColor: theme.colorScheme.outlineVariant,
                      ),
                ),
              ),
            ),
            SizedBox(
              width: CatalogSizes.histogramLabel,
              child: Text(
                '$count',
                textAlign: TextAlign.end,
                style: theme.textTheme.labelSmall?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _NoReviews extends StatelessWidget {
  const _NoReviews();

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: theme.colorScheme.surfaceContainerLow,
        borderRadius: BorderRadius.circular(AppRadius.lg),
      ),
      child: Row(
        children: <Widget>[
          Icon(
            PhosphorIconsLight.chatCircleText,
            size: 32,
            color: theme.colorScheme.primary,
          ),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  CatalogStrings.noReviews,
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
                Text(
                  CatalogStrings.noReviewsBody,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ReviewTile extends StatelessWidget {
  const _ReviewTile({required this.review});

  final ProductReview review;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final DateTime? date = review.createdAt;

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.sm),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Stars(value: review.rating.toDouble(), size: 14),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Text(
                  <String>[
                    CatalogStrings.reviewAuthor,
                    if (date != null) DateFormat('d MMM yyyy').format(date),
                  ].join(' · '),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ),
            ],
          ),
          if (review.verifiedPurchase) ...<Widget>[
            const SizedBox(height: AppSpacing.xs),
            Row(
              children: <Widget>[
                const Icon(
                  PhosphorIconsFill.sealCheck,
                  size: 14,
                  color: AppColors.success,
                ),
                const SizedBox(width: AppSpacing.xs),
                Text(
                  CatalogStrings.verifiedPurchase,
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: AppColors.success,
                  ),
                ),
              ],
            ),
          ],
          if (review.body != null) ...<Widget>[
            const SizedBox(height: AppSpacing.xs),
            Text(review.body!, style: theme.textTheme.bodyMedium),
          ],
          if (review.adminReply != null) ...<Widget>[
            const SizedBox(height: AppSpacing.sm),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(AppSpacing.sm),
              decoration: BoxDecoration(
                color: theme.colorScheme.surfaceContainerHighest,
                borderRadius: BorderRadius.circular(AppRadius.sm),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    CatalogStrings.optexReply,
                    style: theme.textTheme.labelSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  Text(review.adminReply!, style: theme.textTheme.bodySmall),
                ],
              ),
            ),
          ],
          const Divider(height: AppSpacing.lg),
        ],
      ),
    );
  }
}

class _WriteReviewSheet extends ConsumerStatefulWidget {
  const _WriteReviewSheet({required this.product});

  final Product product;

  @override
  ConsumerState<_WriteReviewSheet> createState() => _WriteReviewSheetState();
}

class _WriteReviewSheetState extends ConsumerState<_WriteReviewSheet> {
  final TextEditingController _body = TextEditingController();
  int _rating = 0;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _body.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_rating == 0) {
      setState(() => _error = CatalogStrings.reviewPickRating);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(catalogRepositoryProvider)
          .createReview(
            productId: widget.product.id,
            rating: _rating,
            body: _body.text,
          );
      if (!mounted) return;
      final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
      Navigator.of(context).pop();
      messenger.showSnackBar(
        const SnackBar(content: Text(CatalogStrings.reviewSubmitted)),
      );
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = e.message;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: EdgeInsets.fromLTRB(
        AppSpacing.md,
        0,
        AppSpacing.md,
        MediaQuery.viewInsetsOf(context).bottom + AppSpacing.md,
      ),
      child: SafeArea(
        top: false,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              CatalogStrings.reviewSheetTitle,
              style: theme.textTheme.titleLarge,
            ),
            const SizedBox(height: AppSpacing.xs),
            Text(
              widget.product.name,
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.outline,
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            Text(
              CatalogStrings.reviewRatingPrompt,
              style: theme.textTheme.bodyMedium,
            ),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: <Widget>[
                for (int i = 1; i <= 5; i++)
                  IconButton(
                    onPressed: _busy ? null : () => setState(() => _rating = i),
                    tooltip: CatalogStrings.starTooltip(i),
                    icon: Icon(
                      i <= _rating ? AppIcons.star : PhosphorIconsRegular.star,
                      size: 36,
                      color: AppColors.warning,
                    ),
                  ),
              ],
            ),
            const SizedBox(height: AppSpacing.sm),
            TextField(
              controller: _body,
              enabled: !_busy,
              maxLines: 4,
              maxLength: 2000,
              textCapitalization: TextCapitalization.sentences,
              decoration: const InputDecoration(
                hintText: CatalogStrings.reviewBodyHint,
              ),
            ),
            if (_error != null) ...<Widget>[
              Text(
                _error!,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.error,
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
            ],
            FilledButton(
              onPressed: _busy ? null : _submit,
              child: _busy
                  ? const SizedBox(
                      height: 18,
                      width: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Text(CatalogStrings.reviewSubmit),
            ),
          ],
        ),
      ),
    );
  }
}
