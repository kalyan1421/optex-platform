import 'package:flutter/material.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../domain/product.dart';
import 'catalog_sizes.dart';
import 'product_card.dart';

/// Height of a product rail: one card at rail width.
double productRailHeight(BuildContext context) =>
    productCardExtent(context, CatalogSizes.railCardWidth);

/// A horizontally scrolling row of product cards, for the home sections and
/// "You may also like" on the product page.
class ProductRail extends StatelessWidget {
  const ProductRail({
    super.key,
    required this.products,
    this.noHero = const <String>{},
  });

  final List<Product> products;

  /// Product ids whose card must not carry a Hero, because the same product
  /// already has one elsewhere on this screen.
  final Set<String> noHero;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: productRailHeight(context),
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
        itemCount: products.length,
        separatorBuilder: (BuildContext context, int index) =>
            const SizedBox(width: AppSpacing.sm + AppSpacing.xs),
        itemBuilder: (BuildContext context, int index) {
          final Product product = products[index];
          return ProductRailCard(
            product: product,
            hero: !noHero.contains(product.id),
          );
        },
      ),
    );
  }
}
