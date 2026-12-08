import 'package:flutter_riverpod/flutter_riverpod.dart';

/// What the catalog knows about an add-to-cart tap.
///
/// Deliberately flat and free of catalog types: the commerce slice should not
/// have to import `features/catalog/domain/product.dart` to consume this, and
/// the cart API (`POST /cart/items`) wants a product id and a quantity, not a
/// product row. The extra fields are for optimistic UI and analytics only.
class AddToCartIntent {
  const AddToCartIntent({
    required this.productId,
    required this.slug,
    required this.name,
    required this.priceKes,
    this.quantity = 1,
    this.imageUrl,
    this.lens,
  });

  final String productId;
  final String slug;
  final String name;
  final num priceKes;
  final int quantity;
  final String? imageUrl;

  /// The lens configurator choice as the cart API's `lens` body (ids only;
  /// the server prices it). A plain map so commerce need not import catalog.
  final Map<String, dynamic>? lens;
}

/// The hook the commerce slice implements.
///
/// Throwing an `ApiException` is the expected failure mode; the catalog
/// surfaces `e.message` in a snackbar and does not interpret it further.
typedef AddToCartHandler = Future<void> Function(AddToCartIntent intent);

/// The cart mutation behind every add-to-cart affordance.
///
/// The catalog owns the *button* — where it appears, whether stock allows it,
/// what the intent contains — and nothing else. Cart state, the signed-out
/// redirect, quantity bounds and server totals belong to the commerce slice.
///
/// `main.dart` overrides this with `buildAddToCartHandler`
/// (`integration/cart_bridge.dart`). The null default only remains for tests
/// and previews that run without the commerce slice; the button then says so
/// plainly instead of pretending to work.
final Provider<AddToCartHandler?> addToCartHandlerProvider =
    Provider<AddToCartHandler?>((Ref ref) => null);
