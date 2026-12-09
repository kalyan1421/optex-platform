import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/router/routes.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../ui_kit/ui_kit.dart';
import '../catalog_links.dart';
import '../catalog_strings.dart';
import '../domain/category.dart';
import '../domain/product.dart';
import '../domain/product_filters.dart';
import '../domain/promo_banner.dart';
import '../state/catalog_providers.dart';
import 'widgets/async_section.dart';
import 'widgets/banner_carousel.dart';
import 'widgets/catalog_sizes.dart';
import 'widgets/home_sections.dart';
import 'widgets/product_rail.dart';
import 'widgets/skeleton.dart';

/// The home screen: greeting, a search pill that stays pinned, the banner
/// carousel, "Shop by need", the product rows, and cards for try-on, eye
/// tests and branches.
///
/// Each section owns its own request and its own three states, so one slow
/// or failing section leaves the rest of the page usable — a banner outage
/// must not take the catalogue down with it.
class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  Future<void> _refresh(WidgetRef ref) async {
    ref
      ..invalidate(activeBannersProvider)
      ..invalidate(categoriesProvider)
      ..invalidate(trendingProductsProvider)
      ..invalidate(newArrivalsProvider)
      ..invalidate(featuredProductsProvider)
      ..invalidate(testimonialsProvider);
    await Future.wait<void>(<Future<void>>[
      _settle(ref.read(activeBannersProvider.future)),
      _settle(ref.read(categoriesProvider.future)),
      _settle(ref.read(trendingProductsProvider.future)),
      _settle(ref.read(newArrivalsProvider.future)),
      _settle(ref.read(featuredProductsProvider.future)),
      _settle(ref.read(testimonialsProvider.future)),
    ]);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final List<Widget> sections = <Widget>[
      const _HeroSection(),
      const _NeedSection(),
      const _ProductSections(),
      const SizedBox(height: AppSpacing.lg),
      PromoCard(
        icon: AppIcons.tryOn,
        title: CatalogStrings.tryOnPromoTitle,
        body: CatalogStrings.tryOnPromoBody,
        cta: CatalogStrings.tryOnPromoCta,
        onTap: () => context.push(Routes.tryOn),
      ),
      const SizedBox(height: AppSpacing.sm + AppSpacing.xs),
      PromoCard(
        icon: AppIcons.eyeTest,
        title: CatalogStrings.eyeTestTitle,
        body: CatalogStrings.eyeTestBody,
        cta: CatalogStrings.eyeTestCta,
        tone: AppColors.success,
        onTap: () => context.push(Routes.appointmentBooking),
      ),
      const SizedBox(height: AppSpacing.sm + AppSpacing.xs),
      PromoCard(
        icon: AppIcons.branches,
        title: CatalogStrings.visitBranchTitle,
        body: CatalogStrings.visitBranchBody,
        cta: CatalogStrings.visitBranchCta,
        tone: AppColors.brandDark,
        // A tab, so `go` rather than stacking it on Home.
        onTap: () => context.go(Routes.branches),
      ),
      const TestimonialsSection(),
    ];

    return Scaffold(
      body: RefreshIndicator(
        onRefresh: () => _refresh(ref),
        edgeOffset: kToolbarHeight + CatalogSizes.searchPill,
        child: CustomScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          slivers: <Widget>[
            SliverAppBar(
              pinned: true,
              automaticallyImplyLeading: false,
              backgroundColor: theme.scaffoldBackgroundColor,
              surfaceTintColor: Colors.transparent,
              titleSpacing: AppSpacing.md,
              title: const Row(
                children: <Widget>[
                  HomeAvatar(),
                  SizedBox(width: AppSpacing.sm + AppSpacing.xs),
                  Expanded(child: HomeGreeting()),
                ],
              ),
              actions: const <Widget>[HeaderActions()],
              bottom: const PreferredSize(
                preferredSize: Size.fromHeight(
                  CatalogSizes.searchPill + AppSpacing.sm,
                ),
                child: HomeSearchPill(),
              ),
            ),
            SliverPadding(
              padding: const EdgeInsets.only(
                top: AppSpacing.sm,
                bottom: AppSpacing.xl,
              ),
              sliver: SliverList.list(
                children: <Widget>[
                  for (int i = 0; i < sections.length; i++)
                    FadeSlideIn(index: i, child: sections[i]),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Waits for a section's request and swallows its failure.
///
/// The section that owns the request renders its own error; the pull-to-
/// refresh spinner only needs to know when everything has settled, and one
/// failed section must not cut the others short.
Future<void> _settle(Future<Object?> future) async {
  try {
    await future;
  } on Object {
    return;
  }
}

class _HeroSection extends ConsumerWidget {
  const _HeroSection();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<List<PromoBanner>> banners = ref.watch(
      activeBannersProvider,
    );

    return banners.when(
      loading: () => const HeroSkeleton(),
      // A failed banner request still gets a hero — the page has to open with
      // something — plus one quiet line offering to try again.
      error: (Object error, StackTrace _) => Column(
        children: <Widget>[
          const HeroFallback(),
          InlineSectionError(
            error: error,
            onRetry: () => ref.invalidate(activeBannersProvider),
          ),
        ],
      ),
      data: (List<PromoBanner> data) =>
          data.isEmpty ? const HeroFallback() : BannerCarousel(banners: data),
    );
  }
}

class _NeedSection extends ConsumerWidget {
  const _NeedSection();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<List<Category>> categories = ref.watch(categoriesProvider);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        SectionTitle(
          title: CatalogStrings.shopByNeed,
          subtitle: CatalogStrings.shopByNeedSubtitle,
          actionLabel: CatalogStrings.seeAll,
          onAction: () => context.push(shopLocation()),
        ),
        categories.when(
          loading: () => const NeedTilesSkeleton(),
          error: (Object error, StackTrace _) => InlineSectionError(
            error: error,
            onRetry: () => ref.invalidate(categoriesProvider),
          ),
          data: (List<Category> data) => data.isEmpty
              ? const Padding(
                  padding: EdgeInsets.symmetric(horizontal: AppSpacing.md),
                  child: AnimatedEmptyState(
                    art: EmptyArt.frames,
                    title: CatalogStrings.noCategories,
                    message: CatalogStrings.noCategoriesBody,
                  ),
                )
              : NeedTiles(categories: data),
        ),
      ],
    );
  }
}

/// The three product rows. Built together so a frame that appears in more
/// than one row carries the Hero to its product page only from the first —
/// two Heroes with one tag on a route is an error.
class _ProductSections extends ConsumerWidget {
  const _ProductSections();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final List<_Row> rows = <_Row>[
      _Row(
        title: CatalogStrings.trendingNow,
        subtitle: CatalogStrings.trendingSubtitle,
        provider: trendingProductsProvider,
        // No list sorts by trending, so there is no honest "see all".
      ),
      _Row(
        title: CatalogStrings.newIn,
        subtitle: CatalogStrings.newInSubtitle,
        provider: newArrivalsProvider,
        seeAll: shopLocation(sort: ProductSortOption.newest),
      ),
      _Row(
        title: CatalogStrings.ourPicks,
        subtitle: CatalogStrings.ourPicksSubtitle,
        provider: featuredProductsProvider,
        seeAll: shopLocation(sort: ProductSortOption.featured),
      ),
    ];

    final Set<String> shown = <String>{};
    final List<Widget> children = <Widget>[];
    for (final _Row row in rows) {
      final AsyncValue<List<Product>> value = ref.watch(row.provider);
      final List<Product>? data = value.value;
      // A curated row with nothing curated in it is simply left out.
      if (!value.isLoading && !value.hasError && (data?.isEmpty ?? true)) {
        continue;
      }
      final Set<String> noHero = <String>{
        for (final Product p in data ?? const <Product>[])
          if (shown.contains(p.id)) p.id,
      };
      shown.addAll(data?.map((Product p) => p.id) ?? const <String>[]);

      children
        ..add(
          SectionTitle(
            title: row.title,
            subtitle: row.subtitle,
            actionLabel: row.seeAll == null ? null : CatalogStrings.seeAll,
            onAction: row.seeAll == null
                ? null
                : () => context.push(row.seeAll!),
          ),
        )
        ..add(
          value.when(
            skipLoadingOnRefresh: true,
            loading: () => const ProductRailSkeleton(),
            error: (Object error, StackTrace _) => InlineSectionError(
              error: error,
              onRetry: () => ref.invalidate(row.provider),
            ),
            data: (List<Product> products) =>
                ProductRail(products: products, noHero: noHero),
          ),
        );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: children,
    );
  }
}

class _Row {
  const _Row({
    required this.title,
    required this.subtitle,
    required this.provider,
    this.seeAll,
  });

  final String title;
  final String subtitle;
  final FutureProvider<List<Product>> provider;
  final String? seeAll;
}
