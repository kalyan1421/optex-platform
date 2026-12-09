import 'package:flutter/material.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import 'catalog_sizes.dart';
import 'product_card.dart';
import 'product_rail.dart';

/// Shimmer placeholders in the shape of catalogue content.
///
/// A skeleton the shape of what is coming stops the layout jumping when it
/// lands. Every group sits under one [Shimmer], so a grid of placeholders
/// costs one animation, and the ui_kit shimmer already holds still for
/// reduced motion.

/// A grid card's silhouette: square photo, tag, two lines, price.
class ProductCardSkeleton extends StatelessWidget {
  const ProductCardSkeleton({super.key});

  @override
  Widget build(BuildContext context) => Container(
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(AppRadius.md),
      border: Border.all(color: Theme.of(context).dividerColor),
    ),
    clipBehavior: Clip.antiAlias,
    child: const Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        AspectRatio(aspectRatio: 1, child: ShimmerBox(radius: 0)),
        Padding(
          padding: EdgeInsets.all(AppSpacing.sm),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              ShimmerBox(width: 56, height: 14, radius: AppRadius.pill),
              SizedBox(height: AppSpacing.sm),
              ShimmerBox(height: 12),
              SizedBox(height: AppSpacing.xs),
              ShimmerBox(width: 96, height: 12),
              SizedBox(height: AppSpacing.sm),
              ShimmerBox(width: 72, height: 16),
            ],
          ),
        ),
      ],
    ),
  );
}

/// A list card's silhouette: wide photo, then three lines.
class ProductListCardSkeleton extends StatelessWidget {
  const ProductListCardSkeleton({super.key});

  @override
  Widget build(BuildContext context) => Container(
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(AppRadius.lg),
      border: Border.all(color: Theme.of(context).dividerColor),
    ),
    clipBehavior: Clip.antiAlias,
    child: const Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        AspectRatio(
          aspectRatio: CatalogSizes.listPhotoAspect,
          child: ShimmerBox(radius: 0),
        ),
        Padding(
          padding: EdgeInsets.all(AppSpacing.md),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              ShimmerBox(width: 80, height: 12),
              SizedBox(height: AppSpacing.sm),
              ShimmerBox(height: 16),
              SizedBox(height: AppSpacing.sm),
              ShimmerBox(width: 110, height: 18),
            ],
          ),
        ),
      ],
    ),
  );
}

/// A horizontal rail of card silhouettes, at the real rail's height.
class ProductRailSkeleton extends StatelessWidget {
  const ProductRailSkeleton({super.key, this.count = 3});

  final int count;

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Loading',
    child: SizedBox(
      height: productRailHeight(context),
      child: Shimmer(
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          physics: const NeverScrollableScrollPhysics(),
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
          itemCount: count,
          separatorBuilder: (BuildContext context, int index) =>
              const SizedBox(width: AppSpacing.sm + AppSpacing.xs),
          itemBuilder: (BuildContext context, int index) => const SizedBox(
            width: CatalogSizes.railCardWidth,
            child: ProductCardSkeleton(),
          ),
        ),
      ),
    ),
  );
}

/// The hero carousel's rounded card.
class HeroSkeleton extends StatelessWidget {
  const HeroSkeleton({super.key});

  @override
  Widget build(BuildContext context) => const Padding(
    padding: EdgeInsets.symmetric(horizontal: AppSpacing.md),
    child: Shimmer(
      child: ShimmerBox(height: CatalogSizes.hero, radius: AppRadius.lg),
    ),
  );
}

/// The "Shop by need" tiles.
class NeedTilesSkeleton extends StatelessWidget {
  const NeedTilesSkeleton({super.key});

  @override
  Widget build(BuildContext context) => SizedBox(
    height: needTilesHeight(context),
    child: Shimmer(
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        physics: const NeverScrollableScrollPhysics(),
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
        itemCount: 4,
        separatorBuilder: (BuildContext context, int index) =>
            const SizedBox(width: AppSpacing.sm + AppSpacing.xs),
        itemBuilder: (BuildContext context, int index) => const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            ShimmerBox(
              width: CatalogSizes.needTile,
              height: CatalogSizes.needTile,
              radius: AppRadius.lg,
            ),
            SizedBox(height: AppSpacing.sm),
            ShimmerBox(width: 80, height: 14),
          ],
        ),
      ),
    ),
  );
}

/// Height of the "Shop by need" row: the square photo and one label line.
double needTilesHeight(BuildContext context) =>
    CatalogSizes.needTile +
    AppSpacing.sm +
    MediaQuery.textScalerOf(context).scale(20);

/// The product grid's first page, as a sliver, at the real grid's geometry.
class ProductGridSkeleton extends StatelessWidget {
  const ProductGridSkeleton({super.key, required this.gridDelegate});

  final SliverGridDelegate gridDelegate;

  @override
  Widget build(BuildContext context) => SliverPadding(
    padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
    sliver: SliverGrid(
      gridDelegate: gridDelegate,
      delegate: SliverChildBuilderDelegate(
        (BuildContext context, int index) =>
            const Shimmer(child: ProductCardSkeleton()),
        childCount: 6,
      ),
    ),
  );
}

/// The list view's first page, as a sliver.
class ProductListSkeleton extends StatelessWidget {
  const ProductListSkeleton({super.key});

  @override
  Widget build(BuildContext context) => SliverPadding(
    padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
    sliver: SliverList.separated(
      itemCount: 3,
      separatorBuilder: (BuildContext context, int index) =>
          const SizedBox(height: AppSpacing.md),
      itemBuilder: (BuildContext context, int index) =>
          const Shimmer(child: ProductListCardSkeleton()),
    ),
  );
}

/// The product page while it loads: gallery, then title, price and text.
class ProductDetailSkeleton extends StatelessWidget {
  const ProductDetailSkeleton({super.key});

  @override
  Widget build(BuildContext context) => const Shimmer(
    child: SingleChildScrollView(
      physics: NeverScrollableScrollPhysics(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          ShimmerBox(height: CatalogSizes.gallery, radius: 0),
          Padding(
            padding: EdgeInsets.all(AppSpacing.md),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                ShimmerBox(width: 80, height: 12),
                SizedBox(height: AppSpacing.sm),
                ShimmerBox(height: 24),
                SizedBox(height: AppSpacing.sm),
                ShimmerBox(width: 120, height: 16),
                SizedBox(height: AppSpacing.md),
                ShimmerBox(width: 140, height: 28),
                SizedBox(height: AppSpacing.lg),
                ShimmerCard(height: 96),
                SizedBox(height: AppSpacing.md),
                ShimmerBox(height: 14),
                SizedBox(height: AppSpacing.xs),
                ShimmerBox(width: 200, height: 14),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}

/// One wide card placeholder, for a single card section (delivery, quotes).
class CardSkeleton extends StatelessWidget {
  const CardSkeleton({super.key, this.height = 96});

  final double height;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
    child: Shimmer(child: ShimmerCard(height: height)),
  );
}

/// Grid geometry for a product list [crossAxisExtent] wide: two columns with
/// card height from [productCardExtent].
SliverGridDelegate productGridDelegate(
  BuildContext context,
  double crossAxisExtent,
) {
  const double gap = AppSpacing.sm + AppSpacing.xs;
  final double cell = (crossAxisExtent - AppSpacing.md * 2 - gap) / 2;
  return SliverGridDelegateWithFixedCrossAxisCount(
    crossAxisCount: 2,
    mainAxisSpacing: gap,
    crossAxisSpacing: gap,
    mainAxisExtent: productCardExtent(context, cell),
  );
}
