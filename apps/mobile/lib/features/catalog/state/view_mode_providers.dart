import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../domain/product_view_mode.dart';

/// Grid or list, chosen from the View sheet.
///
/// One setting for every product list in the session: someone who prefers
/// big photos wants them in the shop, in a category and in search alike.
class ProductViewModeController extends Notifier<ProductViewMode> {
  @override
  ProductViewMode build() => ProductViewMode.grid;

  void set(ProductViewMode mode) => state = mode;
}

final NotifierProvider<ProductViewModeController, ProductViewMode>
productViewModeProvider =
    NotifierProvider<ProductViewModeController, ProductViewMode>(
      ProductViewModeController.new,
    );
