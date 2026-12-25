import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../../core/models/money.dart';
import '../../../../core/router/routes.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../../core/widgets/app_messenger.dart';
import '../../../compare/domain/compare_item.dart';
import '../../../compare/state/compare_providers.dart';
import '../../../compare/ui/widgets/compare_toggle.dart';
import '../../../support/whatsapp.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../catalog_strings.dart';
import '../../domain/delivery_info.dart';
import '../../domain/product.dart';
import '../../state/catalog_providers.dart';
import 'banner_carousel.dart';
import 'catalog_sizes.dart';
import 'list_controls.dart';
import 'product_card.dart';
import 'product_image.dart';
import 'skeleton.dart';
import 'stock_notice.dart';
import 'wishlist_button.dart';

/// Swipeable photos with pager dots. The first photo shares its Hero with
/// the card the customer tapped, so it flies into place.
class ProductGallery extends StatefulWidget {
  const ProductGallery({super.key, required this.product});

  final Product product;

  @override
  State<ProductGallery> createState() => _ProductGalleryState();
}

class _ProductGalleryState extends State<ProductGallery> {
  final PageController _controller = PageController();
  int _index = 0;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final Product product = widget.product;
    final List<String> urls = product.galleryUrls;
    final ThemeData theme = Theme.of(context);
    final int count = urls.isEmpty ? 1 : urls.length;

    Widget page(int i) {
      final Widget image = ProductImage(
        url: urls.isEmpty ? null : urls[i],
        padding: AppSpacing.lg,
        showLabelOnError: true,
      );
      // Only the first photo is the Hero: one tag per route.
      return Semantics(
        image: true,
        label: CatalogStrings.photoPosition(i + 1, count),
        child: i == 0
            ? Hero(tag: productHeroTag(product.id), child: image)
            : image,
      );
    }

    return Column(
      children: <Widget>[
        Container(
          height: CatalogSizes.gallery,
          color: theme.colorScheme.surfaceContainerLow,
          child: Stack(
            children: <Widget>[
              Positioned.fill(
                child: PageView.builder(
                  controller: _controller,
                  itemCount: count,
                  onPageChanged: (int i) => setState(() => _index = i),
                  itemBuilder: (BuildContext context, int i) => page(i),
                ),
              ),
              if (!product.isPurchasable)
                const Positioned(
                  left: AppSpacing.md,
                  top: AppSpacing.md,
                  child: OutOfStockBadge(),
                ),
              Positioned(
                right: AppSpacing.sm,
                top: AppSpacing.sm,
                child: WishlistButton(product: product, compact: true),
              ),
            ],
          ),
        ),
        if (count > 1) ...<Widget>[
          const SizedBox(height: AppSpacing.sm + AppSpacing.xs),
          PagerDots(count: count, active: _index),
        ],
      ],
    );
  }
}

/// Brand, name, score, price and stock.
class ProductHeadline extends StatelessWidget {
  const ProductHeadline({super.key, required this.product, this.nameKey});

  final Product product;

  /// Lets the page find the name's position for the app-bar title.
  final Key? nameKey;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.md,
        0,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          if (product.brand != null)
            Text(
              product.brand!.toUpperCase(),
              style: theme.textTheme.labelMedium?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
                letterSpacing: 1.2,
                fontWeight: FontWeight.w600,
              ),
            ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            product.name,
            key: nameKey,
            style: theme.textTheme.headlineSmall?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          _RatingLine(product: product),
          const SizedBox(height: AppSpacing.md),
          Text(
            formatKes(product.priceKes),
            style: theme.textTheme.headlineSmall?.copyWith(
              fontWeight: FontWeight.w800,
              color: theme.colorScheme.primary,
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          StockNotice(product: product),
        ],
      ),
    );
  }
}

class _RatingLine extends StatelessWidget {
  const _RatingLine({required this.product});

  final Product product;

  @override
  Widget build(BuildContext context) {
    final double? average = product.ratingAvg;
    if (average == null || product.ratingCount <= 0) {
      final ThemeData theme = Theme.of(context);
      return Text(
        CatalogStrings.noReviewsYet,
        style: theme.textTheme.bodySmall?.copyWith(
          color: theme.colorScheme.onSurfaceVariant,
        ),
      );
    }
    return Align(
      alignment: Alignment.centerLeft,
      child: _ScoreChip(average: average, count: product.ratingCount),
    );
  }
}

class _ScoreChip extends StatelessWidget {
  const _ScoreChip({required this.average, required this.count});

  final double average;
  final int count;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Semantics(
      label: CatalogStrings.ratingLabel(average, count),
      excludeSemantics: true,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Container(
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.sm,
              vertical: 2,
            ),
            decoration: BoxDecoration(
              color: theme.colorScheme.primary,
              borderRadius: BorderRadius.circular(AppRadius.sm),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Text(
                  average.toStringAsFixed(1),
                  style: theme.textTheme.labelMedium?.copyWith(
                    color: theme.colorScheme.onPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(width: 2),
                Icon(
                  AppIcons.star,
                  size: 12,
                  color: theme.colorScheme.onPrimary,
                ),
              ],
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          Text(
            CatalogStrings.reviewCount(count),
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
    );
  }
}

/// One-tap actions under the price: try on (only for frames the camera can
/// draw), compare, and a WhatsApp question (only when the shop has set a
/// number).
class ProductActionChips extends ConsumerWidget {
  const ProductActionChips({super.key, required this.product});

  final Product product;

  Future<void> _whatsapp(String digits) async {
    final Uri uri = whatsappUri(
      digits,
      text: CatalogStrings.whatsAppMessage(product.name),
    );
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {
      // Fall through to the message below.
    }
    showAppMessage("Couldn't open WhatsApp.", isError: true);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final bool tryOn = canTryOn(ref, product);
    final bool comparing = ref.watch(
      compareIdsProvider.select((Set<String> ids) => ids.contains(product.id)),
    );
    final String? whatsapp = ref.watch(whatsappNumberProvider).value;

    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.md,
        0,
      ),
      child: Wrap(
        spacing: AppSpacing.sm,
        runSpacing: AppSpacing.sm,
        children: <Widget>[
          if (tryOn)
            PillChip(
              icon: AppIcons.tryOn,
              label: CatalogStrings.tryOn,
              selected: false,
              onTap: () => context.push(Routes.tryOnOf(product.slug)),
            ),
          PillChip(
            icon: comparing ? kCompareIconOn : kCompareIcon,
            label: comparing
                ? CatalogStrings.comparing
                : CatalogStrings.compare,
            selected: comparing,
            onTap: () => toggleCompare(context, ref, product),
          ),
          if (whatsapp != null)
            PillChip(
              icon: AppIcons.whatsapp,
              label: CatalogStrings.askWhatsApp,
              selected: false,
              onTap: () => _whatsapp(whatsapp),
            ),
        ],
      ),
    );
  }
}

/// Shape, colour and size as three small tiles, from the product's own
/// fields and description. A fact the catalogue does not state is left out.
class ProductFacts extends StatelessWidget {
  const ProductFacts({super.key, required this.product});

  final Product product;

  @override
  Widget build(BuildContext context) {
    final List<(IconData, String, String)> facts = <(IconData, String, String)>[
      if (product.frameShape != null)
        (
          PhosphorIconsLight.eyeglasses,
          CatalogStrings.detailShape,
          product.frameShape!,
        ),
      if (parseColour(product.name, product.description) case final String c)
        (PhosphorIconsLight.palette, CatalogStrings.detailColour, c),
      if (parseFrameSize(product.description) case final String s)
        (PhosphorIconsLight.ruler, CatalogStrings.detailSize, s),
    ];
    if (facts.isEmpty) return const SizedBox.shrink();

    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.md,
        0,
      ),
      // Equal heights, so a fact that wraps does not leave its neighbours short.
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            for (int i = 0; i < facts.length; i++) ...<Widget>[
              if (i > 0) const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Container(
                  padding: const EdgeInsets.all(AppSpacing.sm + AppSpacing.xs),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(AppRadius.md),
                    border: Border.all(color: theme.dividerColor),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Icon(
                        facts[i].$1,
                        size: 20,
                        color: theme.colorScheme.primary,
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        facts[i].$2,
                        style: theme.textTheme.labelSmall?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                      Text(
                        facts[i].$3,
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.labelLarge?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Delivery and collection, from the public delivery settings. Says only what
/// the shop has configured; if the settings cannot be read it says that,
/// rather than quoting a fee from memory.
class DeliveryCard extends ConsumerWidget {
  const DeliveryCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final AsyncValue<DeliveryInfo> info = ref.watch(deliveryInfoProvider);

    Widget line(IconData icon, String text) => Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          FirstLineIcon(
            icon,
            size: 20,
            style: theme.textTheme.bodyMedium,
            color: theme.colorScheme.primary,
          ),
          const SizedBox(width: AppSpacing.sm + AppSpacing.xs),
          Expanded(child: Text(text, style: theme.textTheme.bodyMedium)),
        ],
      ),
    );

    final Widget? body = info.when(
      skipLoadingOnRefresh: true,
      loading: () => null,
      error: (Object error, StackTrace _) => Row(
        children: <Widget>[
          Expanded(
            child: Text(
              CatalogStrings.deliveryFailed,
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ),
          TextButton(
            onPressed: () => ref.invalidate(deliveryInfoProvider),
            child: const Text(CatalogStrings.retry),
          ),
        ],
      ),
      data: (DeliveryInfo d) {
        final List<Widget> lines = <Widget>[
          if (d.hasZones)
            line(AppIcons.delivery, CatalogStrings.deliveryByCounty)
          else if (d.flatFeeKes != null)
            line(
              AppIcons.delivery,
              CatalogStrings.deliveryFlat(formatKes(d.flatFeeKes!)),
            ),
          if (d.freeOverKes != null)
            line(
              PhosphorIconsLight.package,
              CatalogStrings.deliveryFreeOver(formatKes(d.freeOverKes!)),
            ),
          if (d.pickupInStore)
            line(AppIcons.branches, CatalogStrings.pickupFree),
        ];
        return lines.isEmpty
            ? null
            : Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: lines,
              );
      },
    );

    if (info.isLoading && !info.hasValue) {
      return const Padding(
        padding: EdgeInsets.only(top: AppSpacing.md),
        child: CardSkeleton(height: 112),
      );
    }
    if (body == null) return const SizedBox.shrink();

    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.md,
        0,
      ),
      child: Container(
        padding: const EdgeInsets.all(AppSpacing.md),
        decoration: BoxDecoration(
          color: theme.colorScheme.surfaceContainerLow,
          borderRadius: BorderRadius.circular(AppRadius.lg),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(
              CatalogStrings.deliveryTitle,
              style: theme.textTheme.titleSmall?.copyWith(
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: AppSpacing.xs),
            body,
          ],
        ),
      ),
    );
  }
}

/// Key/value rows for everything the catalogue states about the frame.
class ProductDetailsTable extends StatelessWidget {
  const ProductDetailsTable({super.key, required this.product});

  final Product product;

  @override
  Widget build(BuildContext context) {
    final String? colour = parseColour(product.name, product.description);
    final String? size = parseFrameSize(product.description);
    final List<(String, String)> rows = <(String, String)>[
      if (product.brand != null) (CatalogStrings.detailBrand, product.brand!),
      if (product.frameShape != null)
        (CatalogStrings.detailShape, product.frameShape!),
      if (colour != null) (CatalogStrings.detailColour, colour),
      if (size != null) (CatalogStrings.detailSize, size),
      if (product.frameMaterial != null)
        (CatalogStrings.detailMaterial, product.frameMaterial!),
      if (product.gender != null)
        (
          CatalogStrings.detailGender,
          CatalogStrings.facetLabel(product.gender!),
        ),
      if (product.sku.isNotEmpty) (CatalogStrings.detailSku, product.sku),
    ];
    if (rows.isEmpty) return const SizedBox.shrink();

    final ThemeData theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        const SectionTitle(title: CatalogStrings.productDetails),
        Container(
          margin: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(AppRadius.md),
            border: Border.all(color: theme.dividerColor),
          ),
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: <Widget>[
              for (int i = 0; i < rows.length; i++)
                Container(
                  color: i.isEven
                      ? theme.colorScheme.surfaceContainerLow
                      : theme.colorScheme.surface,
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.md,
                    vertical: AppSpacing.sm + AppSpacing.xs,
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      SizedBox(
                        width: CatalogSizes.detailKey,
                        child: Text(
                          rows[i].$1,
                          style: theme.textTheme.bodyMedium?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ),
                      Expanded(
                        child: Text(
                          rows[i].$2,
                          style: theme.textTheme.bodyMedium?.copyWith(
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

/// The description, or a plain line saying there is none yet.
class ProductDescription extends StatelessWidget {
  const ProductDescription({super.key, required this.product});

  final Product product;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final String? text = product.description?.trim();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        const SectionTitle(title: CatalogStrings.description),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
          child: Text(
            text == null || text.isEmpty ? CatalogStrings.noDescription : text,
            style: theme.textTheme.bodyMedium?.copyWith(
              height: 1.5,
              color: text == null || text.isEmpty
                  ? theme.colorScheme.onSurfaceVariant
                  : null,
            ),
          ),
        ),
      ],
    );
  }
}
