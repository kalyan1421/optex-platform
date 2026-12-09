import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../../../core/network/api_exception.dart';
import '../../../../core/providers.dart';
import '../../../../core/router/routes.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../catalog_strings.dart';
import '../../domain/product.dart';
import '../../domain/review.dart';
import '../../state/catalog_providers.dart';
import 'async_section.dart';
import 'section_header.dart';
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

  /// How many reviews to render inline. The page is already long; anyone
  /// wanting all fifty is unusual enough to scroll a sheet for them.
  static const int _inline = 5;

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

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final AsyncValue<ProductReviews> reviews = ref.watch(
      productReviewsProvider(product.id),
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        const SectionHeader(title: CatalogStrings.reviews),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
          child: reviews.when(
            loading: () => const Padding(
              padding: EdgeInsets.symmetric(vertical: AppSpacing.md),
              child: LinearProgressIndicator(minHeight: 2),
            ),
            error: (Object error, StackTrace _) => InlineSectionError(
              error: error is ApiException
                  ? error
                  : const ApiException(
                      message: CatalogStrings.reviewsLoadFailed,
                    ),
              onRetry: () => ref.invalidate(productReviewsProvider(product.id)),
            ),
            data: (ProductReviews data) => Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                if (data.count > 0)
                  StarRating(average: data.averageRating, count: data.count),
                if (data.reviews.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      vertical: AppSpacing.sm,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          CatalogStrings.noReviews,
                          style: theme.textTheme.titleSmall,
                        ),
                        const SizedBox(height: AppSpacing.xs),
                        Text(
                          CatalogStrings.noReviewsBody,
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: theme.colorScheme.outline,
                          ),
                        ),
                      ],
                    ),
                  )
                else
                  for (final ProductReview review in data.reviews.take(
                    _inline,
                  ))
                    _ReviewTile(review: review),
              ],
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
          child: OutlinedButton.icon(
            onPressed: () => _write(context, ref),
            icon: const Icon(Icons.rate_review_outlined),
            label: const Text(CatalogStrings.writeReview),
          ),
        ),
      ],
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
              for (int i = 1; i <= 5; i++)
                Icon(
                  i <= review.rating
                      ? Icons.star_rounded
                      : Icons.star_outline_rounded,
                  size: 16,
                  color: AppColors.warning,
                ),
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
                    color: theme.colorScheme.outline,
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
                  Icons.verified_rounded,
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
                borderRadius: BorderRadius.circular(AppSpacing.sm),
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
                    tooltip: '$i star${i == 1 ? '' : 's'}',
                    icon: Icon(
                      i <= _rating
                          ? Icons.star_rounded
                          : Icons.star_outline_rounded,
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
