import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/router/routes.dart';
import '../../compare/ui/widgets/compare_toggle.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/ui_kit.dart';
import '../catalog_links.dart';
import '../catalog_strings.dart';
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
    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.home),
        title: const Text(CatalogStrings.shopTitle),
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
