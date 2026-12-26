import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/router/routes.dart';
import '../../compare/ui/widgets/compare_toggle.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/ui_kit.dart';
import '../catalog_links.dart';
import '../catalog_strings.dart';
import '../domain/category.dart';
import '../domain/product_filters.dart';
import '../state/catalog_providers.dart';
import '../state/product_list_controller.dart';
import 'widgets/product_list_view.dart';

/// `/shop` — the whole catalogue, filtered and sorted on the server.
///
/// State lives in `browseListProvider(ProductListId.shop())`, which is not
/// auto-disposed: opening a product and coming back finds the same page, the
/// same filters and the same scroll offset rather than a fresh page one.
class ShopScreen extends ConsumerStatefulWidget {
  const ShopScreen({super.key, this.preset});

  /// Filters carried by the link (`/shop?category=…&shape=…`), so a banner,
  /// a tile or a "see all" can open the shop already narrowed without being
  /// a different screen. Null keeps whatever the list had.
  final ListPreset? preset;

  @override
  ConsumerState<ShopScreen> createState() => _ShopScreenState();
}

class _ShopScreenState extends ConsumerState<ShopScreen> {
  static const ProductListId _id = ProductListId.shop();

  @override
  void initState() {
    super.initState();
    _applyPreset();
  }

  /// A link followed while the shop is already open.
  @override
  void didUpdateWidget(ShopScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.preset?.link != oldWidget.preset?.link) _applyPreset();
  }

  void _applyPreset() {
    final ListPreset? preset = widget.preset;
    if (preset == null) return;

    // Applied through the controller, not held in the widget, so it survives
    // the same way every other filter does — and so re-entering /shop without
    // a preset does not silently reset it.
    Future<void>.microtask(() {
      if (!mounted) return;
      ref
          .read(browseListProvider(_id).notifier)
          .applyFilters(preset.toFilters());
    });
  }

  @override
  Widget build(BuildContext context) {
    final ProductFilters filters = ref.watch(
      browseListProvider(_id).select((ProductListState s) => s.filters),
    );
    final List<Category> categories =
        ref.watch(categoriesProvider).value ?? const <Category>[];
    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.home),
        title: Text(shopTitleFor(filters, categories)),
        actions: const <Widget>[
          CompareTrayButton(),
          HeaderActions(showSearch: true),
        ],
      ),
      body: ProductListView(
        provider: browseListProvider(_id),
        storageKey: 'shop',
      ),
    );
  }
}

/// The shop's title for the filters it has: the shape or the category when
/// that is the only thing narrowing the list ("Wayfarer" from a Home shape
/// tile), otherwise "All frames". It used to say "All frames" over a list
/// filtered to two wayfarers. A category not in the loaded list (still
/// loading, or retired) falls back to the generic title.
String shopTitleFor(ProductFilters f, List<Category> categories) {
  if (f.activeCount != 1) return CatalogStrings.shopTitle;
  final String? shape = f.shape?.trim();
  if (shape != null && shape.isNotEmpty) return shape;
  final String? slug = f.categorySlug;
  if (slug != null) {
    for (final Category c in categories) {
      if (c.slug == slug || c.id == slug) return c.name;
    }
  }
  return CatalogStrings.shopTitle;
}
