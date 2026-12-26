import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../../core/widgets/async_views.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../catalog_strings.dart';
import '../../domain/product.dart';
import '../../domain/product_filters.dart';
import '../../domain/product_view_mode.dart';
import '../../state/catalog_providers.dart';
import '../../state/product_list_controller.dart';
import '../../state/view_mode_providers.dart';
import 'catalog_sizes.dart';
import 'filter_sheet.dart';
import 'list_controls.dart';
import 'product_card.dart';
import 'skeleton.dart';
import '../../../../core/reloading.dart';

/// A paginated product list with quick filters, a result count, grid or list
/// cards, and the sticky Sort · Filter · View bar.
///
/// Shared by `/shop`, `/category/:slug` and `/search`, because they are the
/// same list reading different endpoints — and because three copies of
/// pagination is three places for the scroll position to be lost.
///
/// **Pagination appends.** Page two is added below page one rather than
/// replacing it, so the scroll offset holds and the items the customer was
/// looking at do not move. The list's state lives in a provider that outlives
/// the route (see `browseListProvider`), so coming back from a product finds
/// it exactly as it was.
///
/// **Filtering is a round trip.** Every control here changes the controller's
/// `ProductFilters` and re-queries from page one. Nothing is narrowed in the
/// client over the page that happens to be loaded.
class ProductListView extends ConsumerStatefulWidget {
  const ProductListView({
    super.key,
    required this.provider,
    required this.storageKey,
    this.showControls = true,
    this.lockedCategorySlug,
    this.header,
    this.emptyTitle = CatalogStrings.noProducts,
    this.emptyMessage = CatalogStrings.noProductsBody,
    this.unfilteredEmptyTitle = CatalogStrings.emptyCatalogue,
    this.unfilteredEmptyMessage = CatalogStrings.emptyCatalogueBody,
    this.emptyArt = EmptyArt.frames,
  });

  /// One entry of [browseListProvider] or [searchListProvider].
  final NotifierProvider<ProductListController, ProductListState> provider;

  /// Distinguishes this list's scroll offset from any other's.
  final String storageKey;

  /// Quick filters, the result count's row and the Sort · Filter · View bar.
  /// Off for search, whose endpoint takes no filters or sort.
  final bool showControls;

  /// Set on a category screen: the category is the screen, so it is not
  /// offered as a filter and "Clear all" does not remove it.
  final String? lockedCategorySlug;

  /// Rendered above everything else. Scrolls away with the content.
  final Widget? header;

  /// Shown when the customer's own filters produced nothing.
  final String emptyTitle;
  final String emptyMessage;

  /// Shown when nothing matches and no filter is to blame — an empty
  /// catalogue, an empty category, a search with no hits.
  final String unfilteredEmptyTitle;
  final String unfilteredEmptyMessage;

  final EmptyArt emptyArt;

  @override
  ConsumerState<ProductListView> createState() => _ProductListViewState();
}

class _ProductListViewState extends ConsumerState<ProductListView> {
  final ScrollController _scrollController = ScrollController();

  /// How many cards of a fresh result set get the staggered entrance; the
  /// rest simply appear as they scroll in.
  static const int _animatedItems = 6;

  @override
  void initState() {
    super.initState();
    _scrollController.addListener(_onScroll);
    // Deferred by a microtask so the controller's first state write lands
    // after this widget's first build rather than during it.
    Future<void>.microtask(() {
      if (!mounted) return;
      unawaited(ref.read(widget.provider.notifier).ensureLoaded());
    });
  }

  @override
  void dispose() {
    _scrollController.removeListener(_onScroll);
    _scrollController.dispose();
    super.dispose();
  }

  void _onScroll() {
    if (!_scrollController.hasClients) return;
    final ScrollPosition position = _scrollController.position;
    if (position.pixels >=
            position.maxScrollExtent - CatalogSizes.loadMoreThreshold &&
        // After a failure the footer's "Try again" asks, not every scroll.
        ref.read(widget.provider).loadMoreError == null) {
      unawaited(ref.read(widget.provider.notifier).loadMore());
    }
  }

  ProductListController get _controller => ref.read(widget.provider.notifier);

  void _apply(ProductFilters next) {
    _controller.applyFilters(next);
    _jumpToTop();
  }

  Future<void> _openFilters(ProductFilters current) async {
    final ProductFilters? next = await showProductFilters(
      context,
      initial: current,
      lockedCategorySlug: widget.lockedCategorySlug,
    );
    if (next == null || !mounted) return;
    _apply(next);
  }

  Future<void> _openSort(ProductSortOption current) async {
    final ProductSortOption? next = await showSortSheet(
      context,
      current: current,
    );
    if (next == null || !mounted || next == current) return;
    _controller.setSort(next);
    _jumpToTop();
  }

  Future<void> _openView(ProductViewMode current) async {
    final ProductViewMode? next = await showViewSheet(
      context,
      current: current,
    );
    if (next == null || !mounted) return;
    ref.read(productViewModeProvider.notifier).set(next);
  }

  /// A new result set starts at the top. Keeping the old offset would land
  /// the customer in the middle of products they have not seen.
  void _jumpToTop() {
    if (_scrollController.hasClients) _scrollController.jumpTo(0);
  }

  int _activeFilters(ProductFilters filters) =>
      filters.activeCount - (widget.lockedCategorySlug != null ? 1 : 0);

  @override
  Widget build(BuildContext context) {
    final ProductListState state = ref.watch(widget.provider);
    final ProductViewMode mode = ref.watch(productViewModeProvider);

    final Widget list = RefreshIndicator(
      onRefresh: () => pullToRefresh(context, _controller.refresh),
      child: CustomScrollView(
        key: PageStorageKey<String>(widget.storageKey),
        controller: _scrollController,
        // Keeps pull-to-refresh and the error/empty states reachable even
        // when the content is shorter than the viewport.
        physics: const AlwaysScrollableScrollPhysics(),
        slivers: <Widget>[
          if (widget.header != null) SliverToBoxAdapter(child: widget.header),
          if (widget.showControls)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.only(top: AppSpacing.sm),
                child: _QuickFilters(
                  filters: state.filters,
                  lockedCategorySlug: widget.lockedCategorySlug,
                  onChanged: _apply,
                ),
              ),
            ),
          if (state.items.isNotEmpty)
            SliverToBoxAdapter(child: _CountRow(total: state.total)),
          ..._body(state, mode),
        ],
      ),
    );

    if (!widget.showControls) return list;

    return Column(
      children: <Widget>[
        Expanded(child: list),
        ListActionBar(
          activeFilters: _activeFilters(state.filters),
          viewMode: mode,
          onSort: () => _openSort(state.filters.sort),
          onFilter: () => _openFilters(state.filters),
          onView: () => _openView(mode),
        ),
      ],
    );
  }

  List<Widget> _body(ProductListState state, ProductViewMode mode) {
    if (state.isLoadingFirstPage) {
      return <Widget>[
        if (mode == ProductViewMode.grid)
          SliverLayoutBuilder(
            builder: (BuildContext context, SliverConstraints c) =>
                ProductGridSkeleton(
                  gridDelegate: productGridDelegate(context, c.crossAxisExtent),
                ),
          )
        else
          const ProductListSkeleton(),
      ];
    }

    if (state.error != null) {
      return <Widget>[
        SliverFillRemaining(
          hasScrollBody: false,
          child: AppErrorView(
            error: state.error!,
            onRetry: () => _controller.refresh(),
          ),
        ),
      ];
    }

    if (state.isEmpty) {
      // A category the screen locked is not a filter the customer applied,
      // so clearing it is not advice worth offering.
      final bool filtered = _activeFilters(state.filters) > 0;
      return <Widget>[
        SliverFillRemaining(
          hasScrollBody: false,
          child: AnimatedEmptyState(
            art: widget.emptyArt,
            title: filtered ? widget.emptyTitle : widget.unfilteredEmptyTitle,
            message: filtered
                ? widget.emptyMessage
                : widget.unfilteredEmptyMessage,
            action: filtered
                ? OutlinedButton(
                    onPressed: () {
                      _controller.clearFilters();
                      _jumpToTop();
                    },
                    child: const Text(CatalogStrings.clearFilters),
                  )
                : null,
          ),
        ),
      ];
    }

    Widget entrance(int index, Product product, Widget child) =>
        index < _animatedItems
        ? FadeSlideIn(
            key: ValueKey<String>('in-${product.id}'),
            index: index,
            child: child,
          )
        : child;

    return <Widget>[
      if (mode == ProductViewMode.grid)
        SliverLayoutBuilder(
          builder: (BuildContext context, SliverConstraints c) => SliverPadding(
            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
            sliver: SliverGrid(
              gridDelegate: productGridDelegate(context, c.crossAxisExtent),
              delegate: SliverChildBuilderDelegate((
                BuildContext context,
                int index,
              ) {
                final Product product = state.items[index];
                return entrance(index, product, ProductCard(product: product));
              }, childCount: state.items.length),
            ),
          ),
        )
      else
        SliverPadding(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
          sliver: SliverList.separated(
            itemCount: state.items.length,
            separatorBuilder: (BuildContext context, int index) =>
                const SizedBox(height: AppSpacing.md),
            itemBuilder: (BuildContext context, int index) {
              final Product product = state.items[index];
              return entrance(
                index,
                product,
                ProductListCard(product: product),
              );
            },
          ),
        ),
      SliverToBoxAdapter(
        child: _Footer(
          state: state,
          onRetry: () => unawaited(_controller.retryLoadMore()),
        ),
      ),
    ];
  }
}

class _CountRow extends StatelessWidget {
  const _CountRow({required this.total});

  final int total;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.xs,
        AppSpacing.md,
        AppSpacing.sm,
      ),
      child: Text(
        CatalogStrings.resultCount(total),
        style: theme.textTheme.bodySmall?.copyWith(
          color: theme.colorScheme.onSurfaceVariant,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

/// Gender and shape values as one-tap chips, from the same sample the
/// filter page uses. Quietly absent while that sample loads or if it fails:
/// the Filter button still offers everything.
class _QuickFilters extends ConsumerWidget {
  const _QuickFilters({
    required this.filters,
    required this.lockedCategorySlug,
    required this.onChanged,
  });

  final ProductFilters filters;
  final String? lockedCategorySlug;
  final ValueChanged<ProductFilters> onChanged;

  /// Enough to fill a phone's width and hint at more, without turning the
  /// row into a second filter page.
  static const int _maxShapes = 6;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final String? slug = lockedCategorySlug;
    final CatalogFacets? facets = slug == null
        ? ref.watch(catalogFacetsProvider).value
        : ref.watch(categoryFacetsProvider(slug)).value;
    if (facets == null) return const SizedBox.shrink();

    final List<QuickFilter> options = <QuickFilter>[
      for (final String g in facets.genders)
        QuickFilter(
          label: CatalogStrings.facetLabel(g),
          isOn: (ProductFilters f) => f.gender == g,
          toggle: (ProductFilters f) =>
              f.copyWith(gender: f.gender == g ? null : g),
        ),
      for (final String s in facets.shapes.take(_maxShapes))
        QuickFilter(
          label: s,
          isOn: (ProductFilters f) => f.shape == s,
          toggle: (ProductFilters f) =>
              f.copyWith(shape: f.shape == s ? null : s),
        ),
    ];

    return QuickFilterChips(
      filters: filters,
      options: options,
      onChanged: onChanged,
    );
  }
}

/// What sits under the last row: a small spinner while the next page loads
/// in place, a retry for the page that failed, or an end-of-list marker.
/// Never nothing — an infinite list that simply stops is indistinguishable
/// from one that broke.
class _Footer extends StatelessWidget {
  const _Footer({required this.state, required this.onRetry});

  final ProductListState state;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);

    if (state.isLoadingMore) {
      return const Padding(
        padding: EdgeInsets.all(AppSpacing.lg),
        child: Center(
          child: SizedBox(
            width: AppSpacing.lg,
            height: AppSpacing.lg,
            child: CircularProgressIndicator(strokeWidth: 2),
          ),
        ),
      );
    }

    if (state.loadMoreError != null) {
      return Padding(
        padding: const EdgeInsets.all(AppSpacing.md),
        child: Column(
          children: <Widget>[
            Text(
              state.loadMoreError!.message,
              textAlign: TextAlign.center,
              style: theme.textTheme.bodySmall,
            ),
            const SizedBox(height: AppSpacing.sm),
            OutlinedButton.icon(
              onPressed: onRetry,
              icon: const Icon(AppIcons.refresh, size: 18),
              label: const Text(CatalogStrings.retry),
            ),
          ],
        ),
      );
    }

    if (state.hasMore) return const SizedBox(height: AppSpacing.lg);

    return Padding(
      padding: const EdgeInsets.all(AppSpacing.lg),
      child: Center(
        child: Text(
          CatalogStrings.endOfList,
          style: theme.textTheme.bodySmall?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          ),
        ),
      ),
    );
  }
}
