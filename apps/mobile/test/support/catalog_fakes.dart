import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/models/paginated.dart';
import 'package:optex_mobile/core/auth/auth_models.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/features/account/state/wishlist_providers.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/catalog/data/catalog_repository.dart';
import 'package:optex_mobile/features/catalog/data/recent_searches_store.dart';
import 'package:optex_mobile/features/catalog/domain/category.dart';
import 'package:optex_mobile/features/catalog/domain/delivery_info.dart';
import 'package:optex_mobile/features/catalog/domain/product.dart';
import 'package:optex_mobile/features/catalog/domain/product_filters.dart';
import 'package:optex_mobile/features/catalog/domain/promo_banner.dart';
import 'package:optex_mobile/features/catalog/domain/review.dart';
import 'package:optex_mobile/features/catalog/domain/testimonial.dart';
import 'package:optex_mobile/features/catalog/state/add_to_cart.dart';
import 'package:optex_mobile/features/catalog/state/catalog_providers.dart';
import 'package:optex_mobile/features/catalog/state/recent_searches.dart';
import 'package:optex_mobile/features/commerce/state/cart_providers.dart';
import 'package:optex_mobile/features/support/whatsapp.dart';
import 'package:optex_mobile/features/try_on/domain/try_on_asset.dart';
import 'package:optex_mobile/features/try_on/state/try_on_providers.dart';

/// A product as the API would send it. Long names and every optional field
/// filled, so layout tests see the worst case.
Product fakeProduct(
  String id, {
  String? name,
  String shape = 'Round',
  String? gender = 'Unisex',
  num price = 3500,
  int stock = 2,
  double? rating = 4.5,
  int ratingCount = 12,
  bool featured = false,
  bool trending = false,
  String? description,
  String? categoryId,
  String? cutout,
}) => Product.fromJson(<String, dynamic>{
  'id': id,
  'sku': 'SKU-$id',
  'slug': 'frame-$id',
  'name': name ?? 'Classic Acetate Frame Number $id in Midnight Navy',
  'brand': 'Optex Collection',
  'frame_shape': shape,
  'frame_material': 'Acetate',
  'gender': gender,
  'description':
      description ??
      'A light acetate frame in navy, size 50□18-140. Comfortable all day.',
  'price_kes': price,
  'images': <String>[],
  'is_active': true,
  'is_featured': featured,
  'is_trending': trending,
  'rating_avg': rating,
  'rating_count': ratingCount,
  'available_stock': stock,
  'category_id': categoryId,
  'try_on_image_url': cutout,
});

/// An in-memory catalogue. Every call is recorded so a test can check what
/// would have gone to the server.
class FakeCatalogRepository extends Fake implements CatalogRepository {
  FakeCatalogRepository({
    List<Product>? products,
    this.categoryList = const <Category>[
      Category(id: 'c1', slug: 'eyeglasses', name: 'Eyeglasses', sortOrder: 1),
      Category(id: 'c2', slug: 'sunglasses', name: 'Sunglasses', sortOrder: 2),
    ],
    this.banners = const <PromoBanner>[],
    this.quotes = const <Testimonial>[],
    this.reviews = const ProductReviews(
      reviews: <ProductReview>[],
      averageRating: null,
      count: 0,
    ),
    this.delivery,
  }) : products =
           products ??
           <Product>[
             for (int i = 1; i <= 8; i++)
               fakeProduct(
                 '$i',
                 shape: i.isEven ? 'Cat-eye' : 'Round',
                 gender: i.isEven ? 'Women' : 'Men',
               ),
           ];

  final List<Product> products;
  final List<Category> categoryList;
  final List<PromoBanner> banners;
  final List<Testimonial> quotes;
  final ProductReviews reviews;
  final DeliveryInfo? delivery;

  final List<ProductFilters> listCalls = <ProductFilters>[];
  final List<String> searchCalls = <String>[];

  Iterable<Product> _matching(ProductFilters f) => products.where(
    (Product p) =>
        (f.shape == null || p.frameShape == f.shape) &&
        (f.gender == null || p.gender == f.gender),
  );

  @override
  Future<Paginated<Product>> listProducts({
    ProductFilters filters = const ProductFilters(),
    int page = 1,
    int limit = 20,
    bool featured = false,
    bool trending = false,
  }) async {
    listCalls.add(filters);
    final List<Product> all = _matching(filters).toList();
    final List<Product> slice = all
        .skip((page - 1) * limit)
        .take(limit)
        .toList();
    return Paginated<Product>(
      items: slice,
      total: all.length,
      page: page,
      pageSize: limit,
    );
  }

  @override
  Future<Paginated<Product>> searchProducts({
    required String term,
    int page = 1,
    int limit = 20,
  }) async {
    searchCalls.add(term);
    final List<Product> hits = products
        .where((Product p) => p.name.toLowerCase().contains(term.toLowerCase()))
        .toList();
    return Paginated<Product>(
      items: hits,
      total: hits.length,
      page: page,
      pageSize: limit,
    );
  }

  @override
  Future<List<Category>> categories() async => categoryList;

  @override
  Future<Category> categoryBySlug(String slug) async =>
      categoryList.firstWhere((Category c) => c.slug == slug);

  @override
  Future<List<PromoBanner>> activeBanners() async => banners;

  @override
  Future<List<Testimonial>> testimonials() async => quotes;

  @override
  Future<DeliveryInfo> deliveryInfo() async =>
      delivery ??
      DeliveryInfo.fromJson(<String, dynamic>{
        'flatFeeKes': 300,
        'freeOverKes': 5000,
        'pickupInStore': true,
        'zones': <dynamic>[],
      });

  @override
  Future<Product> productBySlug(String slug) async =>
      products.firstWhere((Product p) => p.slug == slug);

  @override
  Future<List<Product>> relatedProducts(String productId) async =>
      products.where((Product p) => p.id != productId).take(4).toList();

  @override
  Future<ProductReviews> productReviews(String productId) async => reviews;
}

class _SignedOut extends AuthController {
  @override
  AuthState build() => AuthState.signedOut;
}

class _SignedIn extends AuthController {
  @override
  AuthState build() => const AuthState(
    status: AuthStatus.authenticated,
    user: AuthUser(
      id: 'u1',
      email: 'w@example.test',
      fullName: 'Wanjiru Kamau',
    ),
  );
}

/// Overrides that make a catalogue screen render without a network: the
/// fake repository, a customer (signed out unless [signedIn]), a try-on
/// manifest holding [tryOnSlugs], the shop's WhatsApp number, and the
/// add-to-bag [handler] when given. [realAuth] leaves the app's own auth
/// controller in place, for tests that sign in.
List<dynamic> catalogOverrides(
  FakeCatalogRepository repo, {
  Set<String> tryOnSlugs = const <String>{},
  bool signedIn = false,
  bool realAuth = false,
  String? whatsapp,
  AddToCartHandler? handler,
  MemoryRecentSearchesStore? recentSearches,
}) => <dynamic>[
  catalogRepositoryProvider.overrideWithValue(repo),
  if (!realAuth)
    authControllerProvider.overrideWith(
      signedIn ? _SignedIn.new : _SignedOut.new,
    ),
  // The header badges read these; signed in they would fetch the server.
  wishlistIdsProvider.overrideWithValue(<String>{}),
  cartItemCountProvider.overrideWithValue(0),
  whatsappNumberProvider.overrideWith((Ref ref) async => whatsapp),
  addToCartHandlerProvider.overrideWithValue(handler),
  recentSearchesStoreProvider.overrideWithValue(
    recentSearches ?? MemoryRecentSearchesStore(),
  ),
  tryOnManifestProvider.overrideWith(
    (Ref ref) async => TryOnManifest.parse(
      '{${tryOnSlugs.map((String s) => '"$s":{"src":"$s.png","width":100,"height":40,"eyeLine":0.5}').join(',')}}',
    ),
  ),
];

/// Sets a phone-sized surface (375×812 logical) for the rest of the test.
void usePhoneSize(WidgetTester tester) {
  tester.view.physicalSize = const Size(375, 812);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

/// [child] inside the app theme, under a [ProviderScope] with [overrides].
Widget catalogApp(List<dynamic> overrides, Widget child) => ProviderScope(
  overrides: overrides.cast(),
  child: MaterialApp(theme: AppTheme.light, home: child),
);

/// Lets staggered entrances, provider futures and image fallbacks settle
/// without waiting on a looping shimmer (so never `pumpAndSettle`).
Future<void> settle(WidgetTester tester) async {
  for (int i = 0; i < 12; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}
