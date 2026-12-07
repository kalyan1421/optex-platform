import 'package:flutter/material.dart';

import '../../../../core/theme/app_spacing.dart';
import 'product_rail.dart';

/// Placeholder shapes shown while catalogue content loads.
///
/// A skeleton in the shape of the content tells the customer what is coming
/// and stops the layout jumping when it lands; a centred spinner does
/// neither. Built by hand on [SkeletonPulse] — no shimmer dependency.

/// Gently pulses its subtree's opacity. One animation per skeleton group,
/// not per box, so a grid of placeholders costs a single ticker.
class SkeletonPulse extends StatefulWidget {
  const SkeletonPulse({super.key, required this.child});

  final Widget child;

  @override
  State<SkeletonPulse> createState() => _SkeletonPulseState();
}

class _SkeletonPulseState extends State<SkeletonPulse>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  )..repeat(reverse: true);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // Respect "reduce motion": a static placeholder still does the job.
    if (MediaQuery.disableAnimationsOf(context)) return widget.child;
    return FadeTransition(
      opacity: Tween<double>(begin: 0.45, end: 1).animate(_controller),
      child: widget.child,
    );
  }
}

/// One grey block.
class SkeletonBox extends StatelessWidget {
  const SkeletonBox({super.key, this.width, this.height, this.radius = 8});

  final double? width;
  final double? height;
  final double radius;

  @override
  Widget build(BuildContext context) => Container(
    width: width,
    height: height,
    decoration: BoxDecoration(
      color: Theme.of(context).colorScheme.surfaceContainerHighest,
      borderRadius: BorderRadius.circular(radius),
    ),
  );
}

/// A product card's silhouette: photo, brand, name, price.
class ProductCardSkeleton extends StatelessWidget {
  const ProductCardSkeleton({super.key});

  @override
  Widget build(BuildContext context) => const Card(
    clipBehavior: Clip.antiAlias,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Expanded(child: SkeletonBox(radius: 0)),
        Padding(
          padding: EdgeInsets.all(AppSpacing.sm),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              SkeletonBox(width: 56, height: 10),
              SizedBox(height: AppSpacing.sm),
              SkeletonBox(height: 14),
              SizedBox(height: AppSpacing.xs),
              SkeletonBox(width: 90, height: 14),
              SizedBox(height: AppSpacing.sm),
              SkeletonBox(width: 72, height: 18),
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
  Widget build(BuildContext context) => SizedBox(
    height: productRailHeight,
    child: SkeletonPulse(
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        physics: const NeverScrollableScrollPhysics(),
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
        itemCount: count,
        separatorBuilder: (BuildContext context, int index) =>
            const SizedBox(width: AppSpacing.sm + AppSpacing.xs),
        itemBuilder: (BuildContext context, int index) =>
            const SizedBox(width: 168, child: ProductCardSkeleton()),
      ),
    ),
  );
}

/// The category chip strip.
class CategoryStripSkeleton extends StatelessWidget {
  const CategoryStripSkeleton({super.key});

  @override
  Widget build(BuildContext context) => SizedBox(
    height: 64,
    child: SkeletonPulse(
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        physics: const NeverScrollableScrollPhysics(),
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.md,
          vertical: AppSpacing.sm + AppSpacing.xs,
        ),
        itemCount: 5,
        separatorBuilder: (BuildContext context, int index) =>
            const SizedBox(width: AppSpacing.sm),
        itemBuilder: (BuildContext context, int index) =>
            const SkeletonBox(width: 96, radius: 20),
      ),
    ),
  );
}

/// The hero banner.
class HeroSkeleton extends StatelessWidget {
  const HeroSkeleton({super.key, required this.height});

  final double height;

  @override
  Widget build(BuildContext context) => SkeletonPulse(
    child: Padding(
      padding: const EdgeInsets.all(AppSpacing.md),
      child: SkeletonBox(height: height - AppSpacing.md * 2, radius: 12),
    ),
  );
}

/// The product grid's first page. Uses the real grid's delegate so nothing
/// shifts when the products replace it.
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
            const SkeletonPulse(child: ProductCardSkeleton()),
        childCount: 6,
      ),
    ),
  );
}

/// The product page while it loads: gallery, then title, price and text.
class ProductDetailSkeleton extends StatelessWidget {
  const ProductDetailSkeleton({super.key});

  @override
  Widget build(BuildContext context) => const SkeletonPulse(
    child: SingleChildScrollView(
      physics: NeverScrollableScrollPhysics(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SkeletonBox(height: 320, radius: 0),
          Padding(
            padding: EdgeInsets.all(AppSpacing.md),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                SkeletonBox(width: 80, height: 12),
                SizedBox(height: AppSpacing.sm),
                SkeletonBox(height: 24),
                SizedBox(height: AppSpacing.sm),
                SkeletonBox(width: 120, height: 16),
                SizedBox(height: AppSpacing.md),
                SkeletonBox(width: 140, height: 28),
                SizedBox(height: AppSpacing.lg),
                SkeletonBox(height: 14),
                SizedBox(height: AppSpacing.xs),
                SkeletonBox(height: 14),
                SizedBox(height: AppSpacing.xs),
                SkeletonBox(width: 200, height: 14),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}
