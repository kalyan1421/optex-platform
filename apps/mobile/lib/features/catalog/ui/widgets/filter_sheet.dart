import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../../core/widgets/async_views.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../catalog_strings.dart';
import '../../domain/category.dart';
import '../../domain/product_filters.dart';
import '../../state/catalog_providers.dart';
import 'catalog_sizes.dart';
import 'frame_shape_glyph.dart';
import 'list_controls.dart';

/// Opens the full-screen filter page and resolves with the chosen filters,
/// or null when the customer closed it without applying.
///
/// [lockedCategorySlug] is set on a category screen: that screen's identity
/// is the category, so it is not offered as something to change, and the
/// shape/gender/brand options come from that category alone.
Future<ProductFilters?> showProductFilters(
  BuildContext context, {
  required ProductFilters initial,
  String? lockedCategorySlug,
}) => Navigator.of(context, rootNavigator: true).push<ProductFilters>(
  MaterialPageRoute<ProductFilters>(
    fullscreenDialog: true,
    builder: (BuildContext context) => ProductFilterPage(
      initial: initial,
      lockedCategorySlug: lockedCategorySlug,
    ),
  ),
);

/// The facets the page can show, in rail order.
enum FilterFacet { category, price, shape, gender, brand, material }

extension on FilterFacet {
  String get label => switch (this) {
    FilterFacet.category => CatalogStrings.filterCategory,
    FilterFacet.price => CatalogStrings.filterPrice,
    FilterFacet.shape => CatalogStrings.filterShape,
    FilterFacet.gender => CatalogStrings.filterGender,
    FilterFacet.brand => CatalogStrings.filterBrand,
    FilterFacet.material => CatalogStrings.filterMaterial,
  };

  bool isSet(ProductFilters f) => switch (this) {
    FilterFacet.category => f.categorySlug != null,
    FilterFacet.price => !f.priceBand.isAny,
    FilterFacet.shape => f.shape != null,
    FilterFacet.gender => f.gender != null,
    FilterFacet.brand => f.brand != null,
    FilterFacet.material => f.material != null,
  };
}

/// Two panes: facets down the left with an accent bar on the one open,
/// options on the right, and Clear all / Apply pinned at the foot.
///
/// The API takes one value per facet, so each facet is a single choice
/// (radio marks, plus "Any") rather than checkboxes that would promise a
/// multi-select the server cannot do. Counts per option are not shown: the
/// API has no facet counts, and counting a 100-product sample would be
/// wrong for any larger catalogue. The footer's "Show N results" is a real
/// count for the whole draft, from the server.
class ProductFilterPage extends ConsumerStatefulWidget {
  const ProductFilterPage({
    super.key,
    required this.initial,
    this.lockedCategorySlug,
  });

  final ProductFilters initial;
  final String? lockedCategorySlug;

  @override
  ConsumerState<ProductFilterPage> createState() => _ProductFilterPageState();
}

class _ProductFilterPageState extends ConsumerState<ProductFilterPage> {
  late ProductFilters _draft = widget.initial;
  late FilterFacet _open = widget.lockedCategorySlug == null
      ? FilterFacet.category
      : FilterFacet.price;

  void _set(ProductFilters next) => setState(() => _draft = next);

  List<FilterFacet> _facets(CatalogFacets? facets) => <FilterFacet>[
    if (widget.lockedCategorySlug == null) FilterFacet.category,
    FilterFacet.price,
    if (facets == null || facets.shapes.isNotEmpty) FilterFacet.shape,
    if (facets == null || facets.genders.isNotEmpty) FilterFacet.gender,
    if (facets == null || facets.brands.isNotEmpty) FilterFacet.brand,
    if (facets == null || facets.materials.isNotEmpty) FilterFacet.material,
  ];

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final String? slug = widget.lockedCategorySlug;
    final AsyncValue<CatalogFacets> facets = slug == null
        ? ref.watch(catalogFacetsProvider)
        : ref.watch(categoryFacetsProvider(slug));
    final List<FilterFacet> rail = _facets(facets.value);
    final FilterFacet open = rail.contains(_open) ? _open : rail.first;
    final AsyncValue<int> count = ref.watch(matchCountProvider(_draft));

    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: false,
        title: const Text(CatalogStrings.filtersTitle),
        actions: <Widget>[
          IconButton(
            tooltip: CatalogStrings.closeFilters,
            icon: const Icon(AppIcons.close),
            onPressed: () => Navigator.of(context).pop(),
          ),
        ],
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(1),
          child: Divider(height: 1, color: theme.dividerColor),
        ),
      ),
      body: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          SizedBox(
            width: CatalogSizes.facetRail,
            child: ColoredBox(
              color: theme.colorScheme.surfaceContainerLow,
              child: ListView(
                children: <Widget>[
                  for (final FilterFacet facet in rail)
                    _RailItem(
                      label: facet.label,
                      active: facet == open,
                      hasValue: facet.isSet(_draft),
                      onTap: () => setState(() => _open = facet),
                    ),
                ],
              ),
            ),
          ),
          Expanded(
            child: AnimatedSwitcher(
              duration: MediaQuery.disableAnimationsOf(context)
                  ? Duration.zero
                  : AppMotion.fast,
              child: KeyedSubtree(
                key: ValueKey<FilterFacet>(open),
                child: _options(open, facets),
              ),
            ),
          ),
        ],
      ),
      bottomNavigationBar: DecoratedBox(
        decoration: BoxDecoration(
          color: theme.colorScheme.surface,
          border: Border(top: BorderSide(color: theme.dividerColor)),
        ),
        child: SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(
              AppSpacing.md,
              AppSpacing.sm,
              AppSpacing.md,
              AppSpacing.sm,
            ),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => _set(
                      _draft.cleared(
                        keepCategorySlug: widget.lockedCategorySlug,
                      ),
                    ),
                    child: const Text(CatalogStrings.clearAll),
                  ),
                ),
                const SizedBox(width: AppSpacing.md),
                Expanded(
                  flex: 2,
                  child: FilledButton(
                    onPressed: () => Navigator.of(context).pop(_draft),
                    child: Text(
                      count.hasValue && !count.isLoading
                          ? CatalogStrings.showResults(count.requireValue)
                          : CatalogStrings.apply,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _options(FilterFacet facet, AsyncValue<CatalogFacets> facets) {
    switch (facet) {
      case FilterFacet.category:
        return _CategoryOptions(
          selected: _draft.categorySlug,
          onSelected: (String? s) => _set(_draft.copyWith(categorySlug: s)),
        );
      case FilterFacet.price:
        return _OptionList<PriceBand>(
          title: facet.label,
          options: PriceBand.all,
          labelOf: (PriceBand b) => b.label,
          isSelected: (PriceBand b) => _draft.priceBand.label == b.label,
          onSelected: (PriceBand b) => _set(_draft.withPriceBand(b)),
        );
      case FilterFacet.shape:
      case FilterFacet.gender:
      case FilterFacet.brand:
      case FilterFacet.material:
        return facets.when(
          loading: () => const ShimmerList(count: 5),
          error: (Object error, StackTrace _) => AppErrorView(
            error: error,
            onRetry: () => widget.lockedCategorySlug == null
                ? ref.invalidate(catalogFacetsProvider)
                : ref.invalidate(
                    categoryFacetsProvider(widget.lockedCategorySlug!),
                  ),
          ),
          data: (CatalogFacets data) => _facetOptions(facet, data),
        );
    }
  }

  Widget _facetOptions(FilterFacet facet, CatalogFacets data) {
    final Widget? note = data.isPartial
        ? Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child: Text(
              CatalogStrings.facetSampleNote,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: Theme.of(context).colorScheme.onSurfaceVariant,
              ),
            ),
          )
        : null;

    switch (facet) {
      case FilterFacet.shape:
        return _ShapeOptions(
          shapes: data.shapes,
          selected: _draft.shape,
          onSelected: (String? s) => _set(_draft.copyWith(shape: s)),
          footer: note,
        );
      case FilterFacet.gender:
        return _OptionList<String?>(
          title: facet.label,
          options: <String?>[null, ...data.genders],
          labelOf: (String? v) => v == null
              ? CatalogStrings.filterAny
              : CatalogStrings.facetLabel(v),
          isSelected: (String? v) => _draft.gender == v,
          onSelected: (String? v) => _set(_draft.copyWith(gender: v)),
          footer: note,
        );
      case FilterFacet.brand:
        return _OptionList<String?>(
          title: facet.label,
          options: <String?>[null, ...data.brands],
          labelOf: (String? v) => v ?? CatalogStrings.filterAny,
          isSelected: (String? v) => _draft.brand == v,
          onSelected: (String? v) => _set(_draft.copyWith(brand: v)),
          footer: note,
        );
      case FilterFacet.material:
        return _OptionList<String?>(
          title: facet.label,
          options: <String?>[null, ...data.materials],
          labelOf: (String? v) => v ?? CatalogStrings.filterAny,
          isSelected: (String? v) => _draft.material == v,
          onSelected: (String? v) => _set(_draft.copyWith(material: v)),
          footer: note,
        );
      case FilterFacet.category:
      case FilterFacet.price:
        return const SizedBox.shrink();
    }
  }
}

class _RailItem extends StatelessWidget {
  const _RailItem({
    required this.label,
    required this.active,
    required this.hasValue,
    required this.onTap,
  });

  final String label;
  final bool active;
  final bool hasValue;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Duration d = MediaQuery.disableAnimationsOf(context)
        ? Duration.zero
        : AppMotion.fast;
    return Semantics(
      selected: active,
      button: true,
      child: InkWell(
        onTap: onTap,
        child: AnimatedContainer(
          duration: d,
          color: active ? theme.colorScheme.surface : Colors.transparent,
          constraints: const BoxConstraints(
            minHeight: AppSpacing.minTapTarget + AppSpacing.sm,
          ),
          child: Row(
            children: <Widget>[
              AnimatedContainer(
                duration: d,
                width: CatalogSizes.facetAccent,
                height: AppSpacing.lg,
                decoration: BoxDecoration(
                  color: active
                      ? theme.colorScheme.primary
                      : Colors.transparent,
                  borderRadius: const BorderRadius.horizontal(
                    right: Radius.circular(AppRadius.sm),
                  ),
                ),
              ),
              const SizedBox(width: AppSpacing.sm + AppSpacing.xs),
              Expanded(
                child: Text(
                  label,
                  style: theme.textTheme.bodyMedium?.copyWith(
                    fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                    color: active
                        ? theme.colorScheme.onSurface
                        : theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ),
              if (hasValue)
                Padding(
                  padding: const EdgeInsets.only(right: AppSpacing.sm),
                  child: Container(
                    width: AppSpacing.sm,
                    height: AppSpacing.sm,
                    decoration: BoxDecoration(
                      color: theme.colorScheme.primary,
                      shape: BoxShape.circle,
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

class _PaneHeader extends StatelessWidget {
  const _PaneHeader({required this.title});

  final String title;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.xs,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            title,
            style: theme.textTheme.titleMedium?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
          Text(
            CatalogStrings.filterOneAtATime,
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
    );
  }
}

class _OptionList<T> extends StatelessWidget {
  const _OptionList({
    required this.title,
    required this.options,
    required this.labelOf,
    required this.isSelected,
    required this.onSelected,
    this.footer,
  });

  final String title;
  final List<T> options;
  final String Function(T) labelOf;
  final bool Function(T) isSelected;
  final ValueChanged<T> onSelected;
  final Widget? footer;

  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.only(bottom: AppSpacing.md),
    children: <Widget>[
      _PaneHeader(title: title),
      for (final T option in options)
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm),
          child: ChoiceRow(
            title: labelOf(option),
            selected: isSelected(option),
            onTap: () => onSelected(option),
          ),
        ),
      ?footer,
    ],
  );
}

class _CategoryOptions extends ConsumerWidget {
  const _CategoryOptions({required this.selected, required this.onSelected});

  final String? selected;
  final ValueChanged<String?> onSelected;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return ref
        .watch(categoriesProvider)
        .when(
          loading: () => const ShimmerList(count: 5),
          error: (Object error, StackTrace _) => AppErrorView(
            error: error,
            onRetry: () => ref.invalidate(categoriesProvider),
          ),
          data: (List<Category> data) => _OptionList<Category?>(
            title: CatalogStrings.filterCategory,
            options: <Category?>[null, ...data],
            labelOf: (Category? c) => c?.name ?? CatalogStrings.filterAny,
            isSelected: (Category? c) => selected == c?.slug,
            onSelected: (Category? c) => onSelected(c?.slug),
          ),
        );
  }
}

/// Shapes as cards with a drawn silhouette, two to a row.
class _ShapeOptions extends StatelessWidget {
  const _ShapeOptions({
    required this.shapes,
    required this.selected,
    required this.onSelected,
    this.footer,
  });

  final List<String> shapes;
  final String? selected;
  final ValueChanged<String?> onSelected;
  final Widget? footer;

  @override
  Widget build(BuildContext context) {
    final List<String?> options = <String?>[null, ...shapes];
    return CustomScrollView(
      slivers: <Widget>[
        const SliverToBoxAdapter(
          child: _PaneHeader(title: CatalogStrings.filterShape),
        ),
        SliverPadding(
          padding: const EdgeInsets.all(AppSpacing.sm + AppSpacing.xs),
          sliver: SliverGrid(
            gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 2,
              mainAxisSpacing: AppSpacing.sm,
              crossAxisSpacing: AppSpacing.sm,
              mainAxisExtent: textBoxHeight(context, fixed: 60, text: 24),
            ),
            delegate: SliverChildBuilderDelegate(
              (BuildContext context, int i) => _ShapeCard(
                shape: options[i],
                selected: selected == options[i],
                onTap: () => onSelected(options[i]),
              ),
              childCount: options.length,
            ),
          ),
        ),
        if (footer != null) SliverToBoxAdapter(child: footer),
      ],
    );
  }
}

class _ShapeCard extends StatelessWidget {
  const _ShapeCard({
    required this.shape,
    required this.selected,
    required this.onTap,
  });

  final String? shape;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    final Color tone = selected ? scheme.primary : scheme.onSurfaceVariant;
    return Semantics(
      button: true,
      selected: selected,
      label: shape ?? CatalogStrings.filterAny,
      excludeSemantics: true,
      onTap: onTap,
      child: PressScale(
        child: Material(
          color: selected
              ? scheme.primary.withValues(alpha: 0.06)
              : scheme.surface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AppRadius.md),
            side: BorderSide(
              color: selected ? scheme.primary : theme.dividerColor,
              width: selected ? 1.5 : 1,
            ),
          ),
          child: ButtonInk(
            borderRadius: BorderRadius.circular(AppRadius.md),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.sm),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: <Widget>[
                  SizedBox(
                    height: CatalogSizes.shapeGlyphHeight + AppSpacing.xs,
                    child: shape == null
                        ? Icon(AppIcons.eyeglasses, color: tone)
                        : FrameShapeGlyph(shape: shape!, color: tone),
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  Text(
                    shape ?? CatalogStrings.filterAny,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.labelMedium?.copyWith(
                      color: selected ? scheme.primary : scheme.onSurface,
                      fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
