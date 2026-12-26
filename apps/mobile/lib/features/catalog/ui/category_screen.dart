import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/router/routes.dart';
import '../../compare/ui/widgets/compare_toggle.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/ui_kit.dart';
import '../catalog_links.dart';
import '../catalog_strings.dart';
import '../domain/category.dart';
import '../state/catalog_providers.dart';
import '../state/product_list_controller.dart';
import 'widgets/product_list_view.dart';

/// `/category/:slug` — one category's products, with the category itself
/// fetched separately for the title.
///
/// Two requests rather than one because the API has no combined endpoint:
/// `GET /categories/:slug` gives the name (and 404s for a bad slug), while
/// `GET /products?category=<slug>` gives the products. The products list is
/// the page, so a failure to load the *name* degrades to the slug rather than
/// blocking the grid.
class CategoryScreen extends ConsumerStatefulWidget {
  const CategoryScreen({super.key, required this.slug, this.preset});

  final String slug;

  /// Gender or shape chosen on the category sheet, or "See everything".
  /// Null keeps whatever the list had.
  final ListPreset? preset;

  @override
  ConsumerState<CategoryScreen> createState() => _CategoryScreenState();
}

class _CategoryScreenState extends ConsumerState<CategoryScreen> {
  ProductListId get _id => ProductListId.category(widget.slug);

  @override
  void initState() {
    super.initState();
    _applyPreset();
  }

  /// A link followed while a category is already open.
  @override
  void didUpdateWidget(CategoryScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.slug != oldWidget.slug ||
        widget.preset?.link != oldWidget.preset?.link) {
      _applyPreset();
    }
  }

  void _applyPreset() {
    final ListPreset? preset = widget.preset;
    if (preset == null) return;
    Future<void>.microtask(() {
      if (!mounted) return;
      ref
          .read(browseListProvider(_id).notifier)
          .applyFilters(preset.toFilters(lockedCategorySlug: widget.slug));
    });
  }

  /// Only a 404 means the category is genuinely wrong. Any other failure —
  /// a timeout, a 500 — is about the *name* request, and the products grid
  /// underneath can still do its job.
  bool _isNotFound(AsyncValue<Category> category) {
    final Object? error = category.error;
    return error is ApiException && error.isNotFound;
  }

  @override
  Widget build(BuildContext context) {
    final AsyncValue<Category> category = ref.watch(
      categoryBySlugProvider(widget.slug),
    );

    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.shop),
        // Never the slug: `blue-light-glasses` is an address, not a name.
        title: FitTitle(category.value?.name ?? CatalogStrings.shopTitle),
        actions: const <Widget>[
          CompareTrayButton(),
          HeaderActions(showSearch: true),
        ],
      ),
      body: category.hasError && _isNotFound(category)
          ? AnimatedEmptyState(
              art: EmptyArt.frames,
              title: CatalogStrings.categoryNotFound,
              message: CatalogStrings.categoryNotFoundBody,
              action: FilledButton(
                onPressed: () => context.go(Routes.shop),
                child: const Text(CatalogStrings.backToShop),
              ),
            )
          : ProductListView(
              provider: browseListProvider(_id),
              storageKey: 'category:${widget.slug}',
              lockedCategorySlug: widget.slug,
              unfilteredEmptyTitle: CatalogStrings.emptyCategory,
              unfilteredEmptyMessage: CatalogStrings.emptyCategoryBody,
            ),
    );
  }
}
