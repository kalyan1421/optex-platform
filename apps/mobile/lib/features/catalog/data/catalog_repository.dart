import 'dart:async';

import '../../../core/models/paginated.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../../engagement/data/offline_cache.dart';
import '../domain/category.dart';
import '../domain/delivery_info.dart';
import '../domain/json.dart';
import '../domain/product.dart';
import '../domain/product_filters.dart';
import '../domain/promo_banner.dart';
import '../domain/review.dart';
import '../domain/testimonial.dart';

/// Every catalog read, and nothing else.
///
/// Paths are relative to the configured `/api` base. All of these endpoints
/// are `@Public()` in `catalog.module.ts` / `promotions.controller.ts`, so
/// they pass `auth: false` — a signed-out shopper browses the whole catalogue
/// (SPEC-11 story 20), and sending a bearer token we may not have would only
/// invite a refresh round-trip for nothing.
class CatalogRepository {
  const CatalogRepository(this._api, {this.cache});

  final ApiClient _api;

  /// Read-through offline store (SPEC-11 P0-12). Optional so tests and
  /// callers that do not care can construct the repository without one.
  final OfflineCache? cache;

  /// How stale a cached copy may be before it is not worth showing.
  ///
  /// Only ever served when the network is down. Prices shown from a cached
  /// copy are display-only: the cart and checkout re-price server-side, so a
  /// stale figure can never reach a total.
  static const Duration homeMaxAge = Duration(hours: 6);
  static const Duration catalogueMaxAge = Duration(hours: 6);
  static const Duration productMaxAge = Duration(hours: 24);

  static const String cachePrefix = 'catalog:v1:';

  /// Fetches [path] and mirrors the raw response into the offline cache; on a
  /// network failure, serves the cached copy if it is younger than [maxAge].
  ///
  /// The raw API payload is stored rather than a re-serialised model, so the
  /// cached copy goes through exactly the same `fromJson` as a live one.
  Future<Object?> _cachedGet(
    String key,
    Duration maxAge,
    Future<Object?> Function() fetch,
  ) async {
    final OfflineCache? cache = this.cache;
    if (cache == null) return fetch();
    try {
      final Object? json = await fetch();
      // Wrapped because the cache stores a JSON object, and some of these
      // endpoints answer with a bare array.
      unawaited(cache.write('$cachePrefix$key', <String, dynamic>{'v': json}));
      return json;
    } on ApiException catch (e) {
      if (!e.isNetwork) rethrow;
      final CachedDocument? hit = await cache.read(
        '$cachePrefix$key',
        maxAge: maxAge,
      );
      if (hit == null || !hit.value.containsKey('v')) rethrow;
      return hit.value['v'];
    }
  }

  /// Only the unfiltered first page of a list (optionally scoped to one
  /// category) is cached: that is what a customer opens offline, and caching
  /// every filter permutation would fill the store with pages nobody revisits.
  static String? _listCacheKey(
    ProductFilters filters,
    int page,
    int limit,
    bool featured,
    bool trending,
  ) {
    if (page != 1) return null;
    if (filters != ProductFilters(categorySlug: filters.categorySlug)) {
      return null;
    }
    final String scope = featured
        ? 'featured'
        : trending
        ? 'trending'
        : 'list:${filters.categorySlug ?? 'all'}';
    return 'products:$scope:$limit';
  }

  static Duration _listMaxAge(bool featured, bool trending) =>
      featured || trending ? homeMaxAge : catalogueMaxAge;

  /// Default page size. The API's own default is 24 and its ceiling is 100
  /// (`ProductQueryDto`); 20 is four screens of the two-column phone grid,
  /// which is a better fit for a scroll-and-append list.
  static const int defaultPageSize = 20;

  /// The API caps `q` at 120 characters (F-19) and rejects anything longer
  /// with a 400. Clamping here turns a validation error into a truncated
  /// search, which is what the user meant anyway.
  static const int maxSearchLength = 120;

  /// `GET /products`.
  ///
  /// [featured] and [trending] are the migration-0041 curation flags. They
  /// are an override rather than a filter: when nothing is pinned the API
  /// returns the newest-first list instead of an empty page, so a home
  /// section never renders blank on an uncurated catalogue.
  Future<Paginated<Product>> listProducts({
    ProductFilters filters = const ProductFilters(),
    int page = 1,
    int limit = defaultPageSize,
    bool featured = false,
    bool trending = false,
  }) async {
    final Map<String, dynamic> query = filters.toQuery(
      page: page,
      limit: limit,
    );
    if (featured) query['featured'] = true;
    if (trending) query['trending'] = true;

    Future<Map<String, dynamic>> fetch() =>
        _api.get<Map<String, dynamic>>('/products', query: query, auth: false);

    final String? key = _listCacheKey(filters, page, limit, featured, trending);
    final Map<String, dynamic> json = key == null
        ? await fetch()
        : await _cachedGet(key, _listMaxAge(featured, trending), fetch)
              as Map<String, dynamic>;
    return Paginated<Product>.fromJson(json, Product.fromJson);
  }

  /// `GET /products/search`.
  Future<Paginated<Product>> searchProducts({
    required String term,
    int page = 1,
    int limit = defaultPageSize,
  }) async {
    final String trimmed = term.trim();
    final String q = trimmed.length > maxSearchLength
        ? trimmed.substring(0, maxSearchLength)
        : trimmed;

    final Map<String, dynamic> json = await _api.get<Map<String, dynamic>>(
      '/products/search',
      query: <String, dynamic>{'q': q, 'page': page, 'limit': limit},
      auth: false,
    );
    return Paginated<Product>.fromJson(json, Product.fromJson);
  }

  /// `GET /products/:slug`. 404s for a missing or deactivated product.
  Future<Product> productBySlug(String slug) async {
    final Map<String, dynamic> json = await _cachedGet(
      'product:$slug',
      productMaxAge,
      () => _api.get<Map<String, dynamic>>('/products/$slug', auth: false),
    ) as Map<String, dynamic>;
    return Product.fromJson(json);
  }

  /// `GET /products/:id/related` — up to 8 products in the same category.
  ///
  /// Takes the product **id**, not the slug: the route is guarded by a
  /// `ParseUUIDPipe` and a slug earns a 400.
  Future<List<Product>> relatedProducts(String productId) async {
    final List<dynamic> json = await _api.get<List<dynamic>>(
      '/products/$productId/related',
      auth: false,
    );
    return asObjectList(json).map(Product.fromJson).toList(growable: false);
  }

  /// `GET /categories`, already ordered by `sort_order`.
  Future<List<Category>> categories() async {
    final List<dynamic> json = await _cachedGet(
      'categories',
      homeMaxAge,
      // Shoppers never see a category with nothing on sale in it.
      () => _api.get<List<dynamic>>(
        '/categories',
        query: <String, dynamic>{'inUse': 'true'},
        auth: false,
      ),
    ) as List<dynamic>;
    return asObjectList(json).map(Category.fromJson).toList(growable: false);
  }

  /// `GET /categories/:slug`.
  Future<Category> categoryBySlug(String slug) async {
    final Map<String, dynamic> json = await _api.get<Map<String, dynamic>>(
      '/categories/$slug',
      auth: false,
    );
    return Category.fromJson(json);
  }

  /// `GET /banners` — active banners inside their date window, sorted.
  Future<List<PromoBanner>> activeBanners() async {
    final List<dynamic> json = await _cachedGet(
      'banners',
      homeMaxAge,
      () => _api.get<List<dynamic>>('/banners', auth: false),
    ) as List<dynamic>;
    return asObjectList(json).map(PromoBanner.fromJson).toList(growable: false);
  }

  /// `GET /testimonials` — published customer quotes (SPEC-12 D, public).
  /// Rows with no name or quote are dropped rather than shown blank.
  Future<List<Testimonial>> testimonials() async {
    final List<dynamic> json = await _api.get<List<dynamic>>(
      '/testimonials',
      auth: false,
    );
    return asObjectList(json)
        .map(Testimonial.fromJson)
        .whereType<Testimonial>()
        .toList();
  }

  /// `GET /delivery/options` — the shop's delivery settings (SPEC-12 F,
  /// public). Failures propagate: the product page would rather say it could
  /// not load the fee than quote one of its own.
  Future<DeliveryInfo> deliveryInfo() async {
    final Map<String, dynamic> json = await _api.get<Map<String, dynamic>>(
      '/delivery/options',
      auth: false,
    );
    return DeliveryInfo.fromJson(json);
  }

  /// `GET /products/:productId/reviews` — approved reviews (newest first,
  /// capped at 50 server-side) and the rating aggregate. Public.
  Future<ProductReviews> productReviews(String productId) async {
    final Map<String, dynamic> json = await _api.get<Map<String, dynamic>>(
      '/products/$productId/reviews',
      auth: false,
    );
    return ProductReviews.fromJson(json);
  }

  /// `POST /products/:productId/reviews` — authenticated.
  ///
  /// The review is held as `pending` for moderation, so it does not appear in
  /// the list straight away. The server stamps `verified_purchase` itself; it
  /// does not refuse non-purchasers, and answers a second review of the same
  /// product with a 409 whose message is shown as-is.
  Future<void> createReview({
    required String productId,
    required int rating,
    String? body,
  }) async {
    final String? trimmed = body?.trim();
    await _api.post<dynamic>(
      '/products/$productId/reviews',
      body: <String, dynamic>{
        'rating': rating,
        if (trimmed != null && trimmed.isNotEmpty) 'body': trimmed,
      },
    );
  }
}
