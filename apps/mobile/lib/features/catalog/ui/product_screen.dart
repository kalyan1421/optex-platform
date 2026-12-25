import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:share_plus/share_plus.dart';

import '../catalog_links.dart';
import '../../../core/models/money.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../legal/legal_links.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/ui_kit.dart';
import '../catalog_strings.dart';
import '../domain/lens_option.dart';
import '../domain/product.dart';
import '../state/catalog_providers.dart';
import 'lens_flow/lens_flow.dart';
import 'widgets/add_to_cart_button.dart';
import 'widgets/async_section.dart';
import 'widgets/catalog_sizes.dart';
import 'widgets/home_sections.dart';
import 'widgets/pdp_sections.dart';
import 'widgets/product_card.dart';
import 'widgets/product_rail.dart';
import 'widgets/product_reviews.dart';
import 'widgets/skeleton.dart';

/// `/product/:slug` — the product page.
///
/// Photos, name, score, price and stock; quick actions (try on, compare,
/// WhatsApp); delivery and collection from the shop's own settings; a way
/// to see it at a branch; reviews with a real 5-to-1 breakdown; the details
/// table; and similar frames. The bar at the foot always shows the price
/// and leads into the lens chooser, which adds the frame with the chosen
/// lenses to the bag. A frame with no stock keeps its page, with the
/// reason stated and the buttons disabled.
class ProductScreen extends ConsumerStatefulWidget {
  const ProductScreen({super.key, required this.slug});

  final String slug;

  @override
  ConsumerState<ProductScreen> createState() => _ProductScreenState();
}

class _ProductScreenState extends ConsumerState<ProductScreen> {
  final ScrollController _scroll = ScrollController();

  /// Whether the name has scrolled under the app bar, so the bar should
  /// show it instead.
  final ValueNotifier<bool> _showTitle = ValueNotifier<bool>(false);

  LensChoice? _lens;
  bool _busy = false;

  /// Scroll offset past which the name is hidden under the app bar: the
  /// gallery plus the brand line above the name.
  static const double _titleThreshold = CatalogSizes.gallery + AppSpacing.xl;

  @override
  void initState() {
    super.initState();
    _scroll.addListener(() {
      _showTitle.value = _scroll.offset > _titleThreshold;
    });
  }

  @override
  void dispose() {
    _scroll.dispose();
    _showTitle.dispose();
    super.dispose();
  }

  Future<void> _share(Product product, BuildContext anchor) async {
    final String url = webUri(Routes.productOf(product.slug)).toString();
    final RenderBox? box = anchor.findRenderObject() as RenderBox?;
    await SharePlus.instance.share(
      ShareParams(
        text: CatalogStrings.shareText(product.name, url),
        sharePositionOrigin: box == null
            ? null
            : box.localToGlobal(Offset.zero) & box.size,
      ),
    );
  }

  Future<void> _chooseLenses(Product product) async {
    final LensChoice? choice = await showLensFlow(
      context,
      product: product,
      initial: _lens,
    );
    if (choice == null || !mounted) return;
    setState(() => _lens = choice);
    if (!choice.isComplete) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text(CatalogStrings.lensIncomplete)),
      );
      return;
    }
    await _add(product, choice);
  }

  Future<void> _add(Product product, LensChoice? lens) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final bool added = await addToBag(
        context,
        ref,
        intentFor(product, lens: lens?.toJson()),
      );
      if (!added || !mounted) return;
      await confirmAdded(
        context,
        lens == null || lens.vision.isFrameOnly
            ? CatalogStrings.addedBody(product.name)
            : CatalogStrings.addedWithLensBody(product.name, lens.vision.name),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final AsyncValue<Product> product = ref.watch(
      productBySlugProvider(widget.slug),
    );
    final Product? loaded = product.value;

    return Scaffold(
      appBar: AppBar(
        // The product route can be the first page on its stack (a deep link,
        // a push notification, back from sign-in); give those a way to Shop.
        leading: fallbackBack(context, Routes.shop),
        title: ValueListenableBuilder<bool>(
          valueListenable: _showTitle,
          builder: (BuildContext context, bool show, Widget? _) =>
              AnimatedOpacity(
                opacity: show ? 1 : 0,
                duration: MediaQuery.disableAnimationsOf(context)
                    ? Duration.zero
                    : AppMotion.fast,
                child: Text(
                  loaded?.name ?? CatalogStrings.productTitle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
        ),
        actions: <Widget>[
          if (loaded != null)
            Builder(
              builder: (BuildContext anchor) => IconButton(
                tooltip: CatalogStrings.share,
                icon: const Icon(AppIcons.share),
                onPressed: () => _share(loaded, anchor),
              ),
            ),
          const HeaderActions(),
        ],
      ),
      body: product.when(
        loading: () => const ProductDetailSkeleton(),
        error: (Object error, StackTrace _) => _error(error),
        data: (Product data) => _Body(product: data, controller: _scroll),
      ),
      bottomNavigationBar: loaded == null
          ? null
          : _PurchaseBar(
              product: loaded,
              lens: _lens,
              busy: _busy,
              onChooseLenses: () => _chooseLenses(loaded),
              onAddFrameOnly: () => _add(loaded, null),
            ),
    );
  }

  Widget _error(Object error) {
    // A 404 is not a fault to retry — the product is gone or was never
    // active — so it gets a way out instead of a "Try again" that cannot work.
    if (error is ApiException && error.isNotFound) {
      return AnimatedEmptyState(
        art: EmptyArt.frames,
        title: CatalogStrings.productNotFound,
        message: CatalogStrings.productNotFoundBody,
        action: FilledButton(
          onPressed: () => context.go(shopLocation(everything: true)),
          child: const Text(CatalogStrings.backToShop),
        ),
      );
    }

    return AppErrorView(
      error: error,
      onRetry: () => ref.invalidate(productBySlugProvider(widget.slug)),
    );
  }
}

class _Body extends StatelessWidget {
  const _Body({required this.product, required this.controller});

  final Product product;
  final ScrollController controller;

  @override
  Widget build(BuildContext context) {
    final List<Widget> sections = <Widget>[
      ProductHeadline(product: product),
      ProductActionChips(product: product),
      ProductFacts(product: product),
      const DeliveryCard(),
      const SizedBox(height: AppSpacing.md),
      PromoCard(
        icon: AppIcons.branches,
        title: CatalogStrings.inPersonTitle,
        body: CatalogStrings.inPersonBody,
        cta: CatalogStrings.inPersonCta,
        tone: AppColors.brandDark,
        // A tab, so `go` rather than stacking it on the product.
        onTap: () => context.go(Routes.branches),
      ),
      ProductReviewsSection(product: product),
      ProductDetailsTable(product: product),
      ProductDescription(product: product),
      _Related(product: product),
    ];

    return CustomScrollView(
      controller: controller,
      slivers: <Widget>[
        SliverToBoxAdapter(child: ProductGallery(product: product)),
        SliverPadding(
          padding: const EdgeInsets.only(bottom: AppSpacing.xl),
          sliver: SliverList.list(
            children: <Widget>[
              for (int i = 0; i < sections.length; i++)
                FadeSlideIn(index: i, child: sections[i]),
            ],
          ),
        ),
      ],
    );
  }
}

/// "You may also like": the API's related frames, minus this one. Left out
/// entirely when there are none — an empty row adds nothing to the page.
class _Related extends ConsumerWidget {
  const _Related({required this.product});

  final Product product;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<List<Product>> related = ref.watch(
      relatedProductsProvider(product.id),
    );
    final List<Product>? others = related.value
        ?.where((Product p) => p.id != product.id)
        .toList();
    if (!related.isLoading && !related.hasError && (others?.isEmpty ?? true)) {
      return const SizedBox.shrink();
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        const SectionTitle(title: CatalogStrings.relatedProducts),
        related.when(
          skipLoadingOnRefresh: true,
          loading: () => const ProductRailSkeleton(),
          error: (Object error, StackTrace _) => InlineSectionError(
            error: error,
            onRetry: () => ref.invalidate(relatedProductsProvider(product.id)),
          ),
          data: (List<Product> _) => ProductRail(products: others!),
        ),
      ],
    );
  }
}

/// The bar at the foot of the page: the price so far, then try-on (or
/// "Add frame only" for a frame the camera cannot draw) and "Choose lenses".
class _PurchaseBar extends ConsumerWidget {
  const _PurchaseBar({
    required this.product,
    required this.lens,
    required this.busy,
    required this.onChooseLenses,
    required this.onAddFrameOnly,
  });

  final Product product;
  final LensChoice? lens;
  final bool busy;
  final VoidCallback onChooseLenses;
  final VoidCallback onAddFrameOnly;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final bool buyable = product.isPurchasable && !busy;
    final bool tryOn = canTryOn(ref, product);
    final LensChoice? chosen = lens;
    final String? lensLine = chosen == null || chosen.vision.isFrameOnly
        ? null
        : chosen.lensPriceKes > 0
        ? CatalogStrings.lensPrice(formatKes(chosen.lensPriceKes))
        : CatalogStrings.lensesIncluded;

    return StickyActionBar(
      summary: Row(
        children: <Widget>[
          Text(
            CatalogStrings.framePrice(formatKes(product.priceKes)),
            style: theme.textTheme.titleMedium?.copyWith(
              fontWeight: FontWeight.w800,
            ),
          ),
          if (lensLine != null) ...<Widget>[
            const SizedBox(width: AppSpacing.sm),
            Flexible(
              child: Text(
                lensLine,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ),
          ],
        ],
      ),
      secondary: tryOn
          ? OutlinedButton.icon(
              onPressed: () => context.push(Routes.tryOnOf(product.slug)),
              icon: const Icon(AppIcons.tryOn, size: CatalogSizes.discIcon),
              label: const Text(CatalogStrings.tryOn),
            )
          : OutlinedButton(
              onPressed: buyable ? onAddFrameOnly : null,
              child: const Text(
                CatalogStrings.addFrameOnly,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
      primary: FilledButton(
        onPressed: buyable ? onChooseLenses : null,
        child: busy
            ? const SizedBox(
                width: 18,
                height: 18,
                child: CircularProgressIndicator(strokeWidth: 2),
              )
            : Text(
                product.isPurchasable
                    ? CatalogStrings.chooseLenses
                    : CatalogStrings.outOfStock,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
      ),
    );
  }
}
