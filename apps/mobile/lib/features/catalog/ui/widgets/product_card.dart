import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/models/money.dart';
import '../../../../core/router/routes.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../compare/domain/compare_item.dart';
import '../../../compare/ui/widgets/compare_toggle.dart';
import '../../../try_on/domain/try_on_asset.dart';
import '../../../try_on/state/try_on_providers.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../catalog_strings.dart';
import '../../domain/product.dart';
import 'catalog_sizes.dart';
import 'product_image.dart';
import 'star_rating.dart';
import 'stock_notice.dart';
import 'wishlist_button.dart';

/// The Hero tag shared by a product's card photo and its product-page
/// gallery, so the photo flies between them.
String productHeroTag(String productId) => 'product-image-$productId';

/// Height of a grid or rail card [width] wide: a square photo plus the text
/// block, which grows with the customer's text size so nothing clips.
double productCardExtent(BuildContext context, double width) =>
    width +
    textBoxHeight(
      context,
      fixed: CatalogSizes.gridCardGaps,
      text: CatalogSizes.gridCardText,
    );

/// Whether [product] can be tried on with the camera. The native try-on can
/// only draw frames in its bundled manifest, so that — not the catalogue's
/// `try_on_image_url` — decides whether "Try on" is offered.
bool canTryOn(WidgetRef ref, Product product) => ref.watch(
  tryOnManifestProvider.select(
    (AsyncValue<TryOnManifest> m) => m.value?.contains(product.slug) ?? false,
  ),
);

/// One product as a grid tile: square photo with the heart, score and try-on
/// on it, then the shape and colour tags, brand, name and price.
class ProductCard extends ConsumerWidget {
  const ProductCard({super.key, required this.product, this.hero = true});

  final Product product;

  /// Whether the photo takes part in the Hero flight to the product page.
  /// Off for a second card of the same product on one screen, since two
  /// Heroes with one tag on a route is an error.
  final bool hero;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final bool tryOn = canTryOn(ref, product);

    return PressScale(
      child: Card(
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.md),
          side: BorderSide(color: theme.dividerColor),
        ),
        child: ButtonInk(
          onTap: () => context.push(Routes.productOf(product.slug)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              AspectRatio(
                aspectRatio: 1,
                child: _Photo(product: product, hero: hero, tryOn: tryOn),
              ),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(
                    AppSpacing.sm,
                    AppSpacing.sm,
                    AppSpacing.sm,
                    AppSpacing.sm,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      ProductTags(product: product),
                      const SizedBox(height: AppSpacing.xs),
                      if (product.brand != null)
                        Text(
                          product.brand!.toUpperCase(),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                            letterSpacing: 0.6,
                          ),
                        ),
                      Text(
                        product.name,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.bodyMedium?.copyWith(
                          fontWeight: FontWeight.w600,
                          height: 1.25,
                        ),
                      ),
                      const Spacer(),
                      // Smaller rather than cut: half a price is a wrong price.
                      FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text(
                          formatKes(product.priceKes),
                          maxLines: 1,
                          style: theme.textTheme.titleSmall?.copyWith(
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The same product as one full-width card, for the list view: a wide photo
/// and room for the name, the tags, the compare toggle and a try-on button.
class ProductListCard extends ConsumerWidget {
  const ProductListCard({super.key, required this.product, this.hero = true});

  final Product product;
  final bool hero;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final bool tryOn = canTryOn(ref, product);

    return PressScale(
      scale: 0.985,
      child: Card(
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.lg),
          side: BorderSide(color: theme.dividerColor),
        ),
        child: ButtonInk(
          onTap: () => context.push(Routes.productOf(product.slug)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              AspectRatio(
                aspectRatio: CatalogSizes.listPhotoAspect,
                child: _Photo(
                  product: product,
                  hero: hero,
                  tryOn: false,
                  showCompare: true,
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(AppSpacing.md),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Row(
                      children: <Widget>[
                        if (product.brand != null)
                          Expanded(
                            child: Text(
                              product.brand!.toUpperCase(),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.labelSmall?.copyWith(
                                color: theme.colorScheme.onSurfaceVariant,
                                letterSpacing: 0.6,
                              ),
                            ),
                          )
                        else
                          const Spacer(),
                        Flexible(
                          child: Align(
                            alignment: Alignment.centerRight,
                            child: ProductTags(product: product),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      product.name,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Row(
                      children: <Widget>[
                        Expanded(
                          child: Text(
                            formatKes(product.priceKes),
                            style: theme.textTheme.titleMedium?.copyWith(
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        if (tryOn) TryOnPill(product: product, large: true),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A grid card at rail width, for horizontal rows.
class ProductRailCard extends StatelessWidget {
  const ProductRailCard({super.key, required this.product, this.hero = true});

  final Product product;
  final bool hero;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: CatalogSizes.railCardWidth,
    child: ProductCard(product: product, hero: hero),
  );
}

/// The photo and what sits on it.
class _Photo extends StatelessWidget {
  const _Photo({
    required this.product,
    required this.hero,
    required this.tryOn,
    this.showCompare = false,
  });

  final Product product;
  final bool hero;
  final bool tryOn;
  final bool showCompare;

  @override
  Widget build(BuildContext context) {
    final bool unavailable = !product.isPurchasable;
    final Widget image = ProductImage(url: product.primaryImageUrl);

    return Stack(
      fit: StackFit.expand,
      children: <Widget>[
        Opacity(
          opacity: unavailable ? 0.45 : 1,
          child: hero
              ? Hero(tag: productHeroTag(product.id), child: image)
              : image,
        ),
        Positioned(
          top: AppSpacing.xs,
          right: AppSpacing.xs,
          child: Column(
            children: <Widget>[
              WishlistButton(product: product, compact: true),
              if (showCompare) ...<Widget>[
                const SizedBox(height: AppSpacing.xs),
                CompareToggle(product: product, compact: true),
              ],
            ],
          ),
        ),
        if (unavailable)
          const Positioned(
            top: AppSpacing.sm,
            left: AppSpacing.sm,
            child: OutOfStockBadge(),
          ),
        Positioned(
          left: AppSpacing.sm,
          bottom: AppSpacing.sm,
          child: RatingChip(
            average: product.ratingAvg,
            count: product.ratingCount,
          ),
        ),
        if (tryOn)
          Positioned(
            right: AppSpacing.xs,
            bottom: AppSpacing.xs,
            child: TryOnPill(product: product),
          ),
      ],
    );
  }
}

/// Shape and colour as small tags, from the product's own data. Colour is
/// read out of the name or description the way the compare table does; a
/// frame that states neither shows no tags.
class ProductTags extends StatelessWidget {
  const ProductTags({super.key, required this.product});

  final Product product;

  @override
  Widget build(BuildContext context) {
    final String? shape = product.frameShape;
    final String? colour = parseColour(product.name, product.description);
    if (shape == null && colour == null) {
      return const SizedBox.shrink();
    }
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (shape != null) Flexible(child: _Tag(label: shape)),
        if (shape != null && colour != null)
          const SizedBox(width: AppSpacing.xs),
        if (colour != null) Flexible(child: _Tag(label: colour)),
      ],
    );
  }
}

class _Tag extends StatelessWidget {
  const _Tag({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm - 2,
        vertical: 2,
      ),
      decoration: BoxDecoration(
        color: scheme.primary.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(AppRadius.pill),
      ),
      child: Text(
        label,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(
          color: scheme.primary,
          fontSize: 11,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

/// "Try on": opens the camera try-on with this frame already on.
class TryOnPill extends StatelessWidget {
  const TryOnPill({super.key, required this.product, this.large = false});

  final Product product;

  /// The outlined size used beside the price on a list card.
  final bool large;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    void open() => context.push(Routes.tryOnOf(product.slug));

    if (large) {
      return OutlinedButton.icon(
        onPressed: open,
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(0, AppSpacing.minTapTarget - AppSpacing.sm),
          shape: const StadiumBorder(),
          side: BorderSide(color: theme.colorScheme.primary),
          foregroundColor: theme.colorScheme.primary,
        ),
        icon: const Icon(AppIcons.tryOn, size: CatalogSizes.discIcon),
        label: const Text(CatalogStrings.tryOn),
      );
    }

    return Semantics(
      button: true,
      label: CatalogStrings.tryOn,
      excludeSemantics: true,
      onTap: open,
      child: Material(
        color: theme.colorScheme.surface.withValues(alpha: 0.94),
        shape: StadiumBorder(side: BorderSide(color: theme.dividerColor)),
        child: InkWell(
          customBorder: const StadiumBorder(),
          onTap: open,
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.sm,
              vertical: AppSpacing.xs,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(
                  AppIcons.tryOn,
                  size: 14,
                  color: theme.colorScheme.primary,
                ),
                const SizedBox(width: AppSpacing.xs),
                Text(
                  CatalogStrings.tryOn,
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: theme.colorScheme.primary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
