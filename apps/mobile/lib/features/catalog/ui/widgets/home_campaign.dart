import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/models/money.dart';
import '../../../../core/models/paginated.dart';
import '../../../../core/router/routes.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../catalog_links.dart';
import '../../catalog_strings.dart';
import '../../domain/category.dart';
import '../../domain/delivery_info.dart';
import '../../domain/product.dart';
import '../../state/catalog_providers.dart';
import 'catalog_sizes.dart';
import 'category_sheet.dart';
import 'frame_cutout.dart';

// ── Promo strip ──────────────────────────────────────────────────────────

/// One card of the promo strip.
class PromoItem {
  const PromoItem({
    required this.icon,
    required this.title,
    required this.body,
    required this.location,
    this.isTab = false,
  });

  final IconData icon;
  final String title;
  final String body;
  final String location;

  /// The destination is a tab, so `go` rather than stacking it on Home.
  final bool isTab;
}

/// The promo strip's cards, from the shop's own settings: how the order
/// reaches the customer and when the prescription is needed. Delivery
/// figures only when the shop has one flat rule (county zones would make a
/// single figure wrong); pickup only when it is switched on. Try-on is left
/// to the banner, the campaign card and its tab.
List<PromoItem> promoItems(DeliveryInfo? delivery) {
  final List<PromoItem> items = <PromoItem>[];
  final DeliveryInfo? d = delivery;
  if (d != null && !d.hasZones) {
    final num? free = d.freeOverKes;
    final num? flat = d.flatFeeKes;
    if (free != null) {
      items.add(
        PromoItem(
          icon: AppIcons.delivery,
          title: CatalogStrings.promoFreeDelivery(formatKes(free)),
          body: CatalogStrings.promoDeliveryBody,
          location: shopLocation(everything: true),
        ),
      );
    } else if (flat != null && flat > 0) {
      items.add(
        PromoItem(
          icon: AppIcons.delivery,
          title: CatalogStrings.promoFlatDelivery(formatKes(flat)),
          body: CatalogStrings.promoDeliveryBody,
          location: shopLocation(everything: true),
        ),
      );
    }
  }
  if (d != null && d.pickupInStore) {
    items.add(
      const PromoItem(
        icon: AppIcons.branches,
        title: CatalogStrings.promoPickupTitle,
        body: CatalogStrings.promoPickupBody,
        location: Routes.branches,
        isTab: true,
      ),
    );
  }
  items.add(
    PromoItem(
      icon: AppIcons.prescription,
      title: CatalogStrings.promoPowerTitle,
      body: CatalogStrings.promoPowerBody,
      location: shopLocation(everything: true),
    ),
  );
  return items;
}

/// Rounded cards under the banner, each peeking past the screen edge so the
/// row reads as swipeable.
class PromoStrip extends ConsumerWidget {
  const PromoStrip({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final List<PromoItem> items = promoItems(
      ref.watch(deliveryInfoProvider).value,
    );
    final double cardWidth =
        MediaQuery.sizeOf(context).width * CatalogSizes.promoViewport;
    return Padding(
      padding: const EdgeInsets.only(top: AppSpacing.md),
      child: SizedBox(
        height: textBoxHeight(
          context,
          fixed: CatalogSizes.promoStrip - 74,
          text: 74,
        ),
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
          itemCount: items.length,
          separatorBuilder: (BuildContext context, int index) =>
              const SizedBox(width: AppSpacing.sm + AppSpacing.xs),
          itemBuilder: (BuildContext context, int i) => SizedBox(
            width: cardWidth,
            child: _PromoCardTile(
              item: items[i],
              tint: AppColors.tileTints[i % AppColors.tileTints.length],
            ),
          ),
        ),
      ),
    );
  }
}

/// Pale studio tints would glare on a dark page, so a card of words there is a
/// plain dark card. The mid-tone photo tiles are dark already and stay.
Color _plain(BuildContext context, Color tint) =>
    Theme.of(context).brightness == Brightness.dark &&
        tint.computeLuminance() > 0.5
    ? AppColors.darkSurface
    : tint;

Color _quiet(BuildContext context) =>
    Theme.of(context).brightness == Brightness.dark
    ? AppColors.darkText.withValues(alpha: 0.86)
    : AppColors.lightMuted;

class _PromoCardTile extends StatelessWidget {
  const _PromoCardTile({required this.item, required this.tint});

  final PromoItem item;
  final Color tint;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    void open() =>
        item.isTab ? context.go(item.location) : context.push(item.location);
    return Semantics(
      button: true,
      label: '${item.title}. ${item.body}',
      excludeSemantics: true,
      onTap: open,
      child: PressScale(
        child: GestureDetector(
          onTap: open,
          child: Container(
            padding: const EdgeInsets.all(AppSpacing.md - 2),
            decoration: BoxDecoration(
              color: _plain(context, tint),
              borderRadius: BorderRadius.circular(AppRadius.lg),
            ),
            child: Row(
              children: <Widget>[
                _IconDisc(icon: item.icon),
                const SizedBox(width: AppSpacing.sm + AppSpacing.xs),
                Expanded(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        item.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.titleSmall?.copyWith(
                          fontWeight: FontWeight.w800,
                          color: AppColors.brandDark.tone(context),
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        item.body,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: _quiet(context),
                        ),
                      ),
                    ],
                  ),
                ),
                Icon(
                  AppIcons.chevronRight,
                  size: 18,
                  color: AppColors.brandDark.tone(context),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _IconDisc extends StatelessWidget {
  const _IconDisc({required this.icon, this.size = 44});

  final IconData icon;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(
      color: Theme.of(context).brightness == Brightness.dark
          ? AppColors.darkRaised
          : Colors.white,
      shape: BoxShape.circle,
    ),
    child: Icon(
      icon,
      size: size * 0.5,
      color: AppColors.brandBlue.tone(context),
    ),
  );
}

// ── Category tiles ───────────────────────────────────────────────────────

/// The first cut-out in [products] that belongs to [category], or null.
String? cutoutFor(Category category, List<Product> products) {
  for (final Product p in products) {
    if (p.categoryId == category.id && p.cutoutUrl != null) {
      return p.cutoutUrl;
    }
  }
  return null;
}

IconData _categoryGlyph(Category c) {
  final String slug = c.slug.toLowerCase();
  if (slug.contains('sun')) return AppIcons.sunglasses;
  if (slug.contains('kid')) return AppIcons.kids;
  return AppIcons.eyeglasses;
}

/// Four square photo tiles to a row: each category, plus a try-on tile when
/// the last row has a gap for it (a lone tile on its own row looks like a
/// mistake). A category tile opens the category sheet (who it is for, shape).
class CategoryTiles extends ConsumerWidget {
  const CategoryTiles({super.key, required this.categories});

  final List<Category> categories;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final List<Product> sample =
        ref.watch(homeShowcaseProvider).value?.items ?? const <Product>[];
    const int perRow = CatalogSizes.tilesPerRow;
    final bool tryOnFits = categories.length % perRow != 0;
    final List<Widget> tiles = <Widget>[
      for (int i = 0; i < categories.length; i++)
        _PhotoTile(
          label: categories[i].name,
          tint: AppColors.tileTint(Theme.of(context).brightness, i),
          cutout: cutoutFor(categories[i], sample),
          glyph: _categoryGlyph(categories[i]),
          onTap: () => showCategorySheet(context, categories[i]),
        ),
      if (tryOnFits)
        _PhotoTile(
          label: CatalogStrings.tryOnTile,
          tint: AppColors.night(Theme.of(context).brightness).first,
          glyph: AppIcons.tryOn,
          onDark: true,
          onTap: () => context.push(Routes.tryOn),
        ),
    ];

    const double gap = AppSpacing.sm + AppSpacing.xs;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
      child: Column(
        children: <Widget>[
          for (int start = 0; start < tiles.length; start += perRow)
            Padding(
              padding: EdgeInsets.only(top: start == 0 ? 0 : gap),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  for (int k = 0; k < perRow; k++) ...<Widget>[
                    if (k > 0) const SizedBox(width: gap),
                    Expanded(
                      child: start + k < tiles.length
                          ? tiles[start + k]
                          : const SizedBox.shrink(),
                    ),
                  ],
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _PhotoTile extends StatelessWidget {
  const _PhotoTile({
    required this.label,
    required this.tint,
    required this.glyph,
    required this.onTap,
    this.cutout,
    this.onDark = false,
  });

  final String label;
  final Color tint;
  final IconData glyph;
  final String? cutout;
  final bool onDark;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final String? url = cutout;
    return Semantics(
      button: true,
      label: label,
      excludeSemantics: true,
      onTap: onTap,
      child: PressScale(
        child: GestureDetector(
          onTap: onTap,
          child: Column(
            children: <Widget>[
              AspectRatio(
                aspectRatio: 1,
                child: Container(
                  decoration: BoxDecoration(
                    color: _plain(context, tint),
                    borderRadius: BorderRadius.circular(AppRadius.lg),
                  ),
                  padding: const EdgeInsets.all(AppSpacing.sm),
                  alignment: Alignment.center,
                  child: url != null
                      ? FrameCutout(url: url, angle: -0.06)
                      : Icon(
                          glyph,
                          size: 34,
                          color: onDark
                              ? Colors.white
                              : AppColors.brandBlue.tone(context),
                        ),
                ),
              ),
              const SizedBox(height: AppSpacing.xs + 2),
              Text(
                label,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                textAlign: TextAlign.center,
                style: theme.textTheme.labelMedium?.copyWith(
                  fontWeight: FontWeight.w700,
                  height: 1.2,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

// ── Shop by shape ────────────────────────────────────────────────────────

/// A frame shape on Home, with a cut-out of one frame in it.
class ShapeEntry {
  const ShapeEntry({
    required this.shape,
    required this.count,
    required this.cutout,
  });

  final String shape;
  final int count;
  final String cutout;
}

/// Shapes present in [products] that have a photographed frame, most
/// stocked first. Shapes without a cut-out are left out rather than shown
/// with a placeholder.
List<ShapeEntry> shapeEntries(List<Product> products, {int max = 6}) {
  final Map<String, int> counts = <String, int>{};
  final Map<String, String> covers = <String, String>{};
  for (final Product p in products) {
    final String? shape = p.frameShape?.trim();
    if (shape == null || shape.isEmpty) continue;
    counts[shape] = (counts[shape] ?? 0) + 1;
    final String? cut = p.cutoutUrl;
    if (cut != null) covers.putIfAbsent(shape, () => cut);
  }
  final List<ShapeEntry> out = <ShapeEntry>[
    for (final MapEntry<String, int> e in counts.entries)
      if (covers[e.key] != null)
        ShapeEntry(shape: e.key, count: e.value, cutout: covers[e.key]!),
  ]..sort((ShapeEntry a, ShapeEntry b) => b.count.compareTo(a.count));
  return out.take(max).toList(growable: false);
}

/// "Shop by shape": a two-column grid of tinted tiles. Left out entirely
/// when the catalogue has fewer than two photographed shapes.
class ShapeGridSection extends ConsumerWidget {
  const ShapeGridSection({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<Paginated<Product>> showcase = ref.watch(
      homeShowcaseProvider,
    );
    final List<ShapeEntry> shapes = shapeEntries(
      showcase.value?.items ?? const <Product>[],
    );
    if (shapes.length < 2) return const SizedBox.shrink();
    // An even number keeps the grid square-edged.
    final List<ShapeEntry> shown = shapes.length.isOdd
        ? shapes.sublist(0, shapes.length - 1)
        : shapes;

    const double gap = AppSpacing.sm + AppSpacing.xs;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        const SectionTitle(
          title: CatalogStrings.shopByShape,
          subtitle: CatalogStrings.shopByShapeSubtitle,
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
          child: Column(
            children: <Widget>[
              for (int i = 0; i < shown.length; i += 2)
                Padding(
                  padding: EdgeInsets.only(top: i == 0 ? 0 : gap),
                  child: Row(
                    children: <Widget>[
                      Expanded(
                        child: _ShapeTile(
                          entry: shown[i],
                          tint: AppColors.tileTint(
                            Theme.of(context).brightness,
                            i + 2,
                          ),
                        ),
                      ),
                      const SizedBox(width: gap),
                      Expanded(
                        child: _ShapeTile(
                          entry: shown[i + 1],
                          tint: AppColors.tileTint(
                            Theme.of(context).brightness,
                            i + 3,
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

class _ShapeTile extends StatelessWidget {
  const _ShapeTile({required this.entry, required this.tint});

  final ShapeEntry entry;
  final Color tint;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Semantics(
      button: true,
      label: '${entry.shape}, ${CatalogStrings.shapeCount(entry.count)}',
      excludeSemantics: true,
      onTap: () => context.push(shopLocation(shape: entry.shape)),
      child: PressScale(
        child: GestureDetector(
          onTap: () => context.push(shopLocation(shape: entry.shape)),
          child: Container(
            height: textBoxHeight(
              context,
              fixed: CatalogSizes.shapeTileHeight - 36,
              text: 36,
            ),
            padding: const EdgeInsets.all(AppSpacing.sm + AppSpacing.xs),
            decoration: BoxDecoration(
              color: _plain(context, tint),
              borderRadius: BorderRadius.circular(AppRadius.lg),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Expanded(
                  child: Center(
                    child: FrameCutout(url: entry.cutout, angle: -0.04),
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                Text(
                  entry.shape,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w800,
                    color: AppColors.brandDark.tone(context),
                  ),
                ),
                Text(
                  CatalogStrings.shapeCount(entry.count),
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: _quiet(context),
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

// ── Try-on campaign card ─────────────────────────────────────────────────

/// A dark campaign card for live try-on, mid-page, with a frame floating on
/// the right.
class TryOnCampaignCard extends ConsumerWidget {
  const TryOnCampaignCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final List<Product> sample =
        ref.watch(homeShowcaseProvider).value?.items ?? const <Product>[];
    String? cut;
    for (final Product p in sample.reversed) {
      if (p.cutoutUrl != null) {
        cut = p.cutoutUrl;
        break;
      }
    }
    final String? frame = cut;

    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.lg,
        AppSpacing.md,
        0,
      ),
      child: Semantics(
        button: true,
        label:
            '${CatalogStrings.campaignTryOnTitle.replaceAll('\n', ' ')}. '
            '${CatalogStrings.tryOnPromoCta}',
        excludeSemantics: true,
        onTap: () => context.push(Routes.tryOn),
        child: PressScale(
          scale: 0.985,
          child: GestureDetector(
            onTap: () => context.push(Routes.tryOn),
            child: Container(
              height: textBoxHeight(
                context,
                fixed: CatalogSizes.campaignCard - 118,
                text: 118,
              ),
              clipBehavior: Clip.antiAlias,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(AppRadius.xl),
                gradient: LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: AppColors.night(theme.brightness),
                ),
              ),
              child: LayoutBuilder(
                builder: (BuildContext context, BoxConstraints box) {
                  final double w = box.maxWidth;
                  return Stack(
                    children: <Widget>[
                      Positioned(
                        right: -w * 0.12,
                        top: -w * 0.1,
                        child: Container(
                          width: w * 0.62,
                          height: w * 0.62,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: Colors.white.withValues(alpha: 0.06),
                          ),
                        ),
                      ),
                      if (frame != null)
                        Positioned(
                          right: AppSpacing.sm,
                          top: AppSpacing.xl,
                          width: w * 0.46,
                          child: FrameCutout(url: frame, angle: -0.08),
                        )
                      else
                        Positioned(
                          right: AppSpacing.lg,
                          top: AppSpacing.lg,
                          child: Icon(
                            AppIcons.tryOn,
                            size: 64,
                            color: Colors.white.withValues(alpha: 0.85),
                          ),
                        ),
                      Positioned(
                        left: AppSpacing.md + AppSpacing.xs,
                        bottom: AppSpacing.md + AppSpacing.xs,
                        width: w * 0.62,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Text(
                              CatalogStrings.campaignTryOnTitle,
                              maxLines: 2,
                              style: theme.textTheme.titleLarge?.copyWith(
                                color: Colors.white,
                                fontWeight: FontWeight.w800,
                                height: 1.15,
                              ),
                            ),
                            const SizedBox(height: AppSpacing.xs + 2),
                            Text(
                              CatalogStrings.campaignTryOnBody,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.bodySmall?.copyWith(
                                color: Colors.white.withValues(alpha: 0.78),
                              ),
                            ),
                            const SizedBox(height: AppSpacing.sm + 2),
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: <Widget>[
                                Text(
                                  CatalogStrings.tryOnPromoCta,
                                  style: theme.textTheme.labelLarge?.copyWith(
                                    color: Colors.white,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                                const SizedBox(width: AppSpacing.xs + 2),
                                const Icon(
                                  AppIcons.arrowRight,
                                  size: 16,
                                  color: Colors.white,
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ],
                  );
                },
              ),
            ),
          ),
        ),
      ),
    );
  }
}

// ── Eye test and branch, side by side ────────────────────────────────────

/// Two half-width cards: book an eye test, visit a branch.
class SpotlightPair extends StatelessWidget {
  const SpotlightPair({super.key});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.lg,
        AppSpacing.md,
        0,
      ),
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Expanded(
              child: _SpotlightCard(
                icon: AppIcons.eyeTest,
                title: CatalogStrings.eyeTestTitle,
                body: CatalogStrings.storyEyeBody,
                cta: CatalogStrings.eyeTestCta,
                tint: AppColors.tintMint,
                onTap: () => context.push(Routes.appointmentBooking),
              ),
            ),
            const SizedBox(width: AppSpacing.sm + AppSpacing.xs),
            Expanded(
              child: _SpotlightCard(
                icon: AppIcons.branches,
                title: CatalogStrings.visitBranchTitle,
                body: CatalogStrings.visitBranchBody,
                cta: CatalogStrings.visitBranchCta,
                tint: AppColors.tintSky,
                // A tab, so `go` rather than stacking it on Home.
                onTap: () => context.go(Routes.branches),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _SpotlightCard extends StatelessWidget {
  const _SpotlightCard({
    required this.icon,
    required this.title,
    required this.body,
    required this.cta,
    required this.tint,
    required this.onTap,
  });

  final IconData icon;
  final String title;
  final String body;
  final String cta;
  final Color tint;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Semantics(
      button: true,
      label: '$title. $body',
      excludeSemantics: true,
      onTap: onTap,
      child: PressScale(
        child: GestureDetector(
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.all(AppSpacing.md - 2),
            decoration: BoxDecoration(
              color: _plain(context, tint),
              borderRadius: BorderRadius.circular(AppRadius.lg),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                _IconDisc(icon: icon, size: 40),
                const SizedBox(height: AppSpacing.sm + AppSpacing.xs),
                Text(
                  title,
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w800,
                    color: AppColors.brandDark.tone(context),
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  body,
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: _quiet(context),
                  ),
                ),
                const Spacer(),
                const SizedBox(height: AppSpacing.sm),
                Row(
                  children: <Widget>[
                    Flexible(
                      child: Text(
                        cta,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.labelLarge?.copyWith(
                          color: AppColors.brandBlue.tone(context),
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                    const SizedBox(width: AppSpacing.xs),
                    Icon(
                      AppIcons.arrowRight,
                      size: 16,
                      color: AppColors.brandBlue.tone(context),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
