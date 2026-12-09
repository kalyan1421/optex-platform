import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/models/paginated.dart';
import '../../../core/providers.dart';
import '../../engagement/state/engagement_providers.dart';
import '../data/catalog_repository.dart';
import '../domain/category.dart';
import '../domain/delivery_info.dart';
import '../domain/product.dart';
import '../domain/product_filters.dart';
import '../domain/promo_banner.dart';
import '../domain/review.dart';
import '../domain/testimonial.dart';

/// The catalog slice's single dependency on core: the shared `ApiClient`.
final Provider<CatalogRepository> catalogRepositoryProvider =
    Provider<CatalogRepository>(
      (Ref ref) => CatalogRepository(
        ref.watch(apiClientProvider),
        cache: ref.watch(offlineCacheProvider),
      ),
    );

/// `GET /categories`. Cached for the session — categories change about as
/// often as the shop fascia does, and the home screen, the shop filter sheet
/// and the category screen all want the same list.
final FutureProvider<List<Category>> categoriesProvider =
    FutureProvider<List<Category>>(
      (Ref ref) => ref.watch(catalogRepositoryProvider).categories(),
    );

/// `GET /banners`.
final FutureProvider<List<PromoBanner>> activeBannersProvider =
    FutureProvider<List<PromoBanner>>(
      (Ref ref) => ref.watch(catalogRepositoryProvider).activeBanners(),
    );

/// Homepage "Our picks" — the curated eight (migration `0041`).
///
/// Only products actually flagged `is_featured`. The API falls back to the
/// newest-first list when nothing is pinned, which would make this rail a
/// copy of "New in" under a label that claims curation; filtering here turns
/// that fallback into an empty list, and the home screen hides the rail.
final FutureProvider<List<Product>> featuredProductsProvider =
    FutureProvider<List<Product>>((Ref ref) async {
      final Paginated<Product> page = await ref
          .watch(catalogRepositoryProvider)
          .listProducts(featured: true, limit: 8);
      return curatedOnly(page.items, (Product p) => p.isFeatured);
    });

/// Homepage "Trending now" — the curated four, `is_trending` only (see
/// [featuredProductsProvider] for why the fallback is filtered out).
final FutureProvider<List<Product>> trendingProductsProvider =
    FutureProvider<List<Product>>((Ref ref) async {
      final Paginated<Product> page = await ref
          .watch(catalogRepositoryProvider)
          .listProducts(trending: true, limit: 4);
      return curatedOnly(page.items, (Product p) => p.isTrending);
    });

/// Homepage "New in" — the eight newest active products.
final FutureProvider<List<Product>> newArrivalsProvider =
    FutureProvider<List<Product>>((Ref ref) async {
      final Paginated<Product> page = await ref
          .watch(catalogRepositoryProvider)
          .listProducts(limit: 8);
      return page.items;
    });

/// A wider sample of the catalogue for the home campaign sections: the
/// built-in banners, the category tiles and "Shop by shape". One request, so
/// those sections agree with each other; `total` is the whole active range.
final FutureProvider<Paginated<Product>> homeShowcaseProvider =
    FutureProvider<Paginated<Product>>((Ref ref) {
      return ref
          .watch(catalogRepositoryProvider)
          .listProducts(limit: _showcaseSampleSize);
    });

const int _showcaseSampleSize = 48;

/// The products of a curated section that really carry the flag.
List<Product> curatedOnly(
  List<Product> items,
  bool Function(Product) flagged,
) => items.where(flagged).toList(growable: false);

/// A real product photo to stand for a category on the home tiles and in
/// search, or null when none of its newest products has one.
///
/// Categories carry no image column, so the tile borrows the first
/// photographed frame in the category rather than inventing artwork. Uses
/// the unfiltered first page, which the repository caches for offline use.
final categoryCoverProvider = FutureProvider.family<String?, String>((
  Ref ref,
  String slug,
) async {
  final Paginated<Product> page = await ref
      .watch(catalogRepositoryProvider)
      .listProducts(filters: ProductFilters(categorySlug: slug), limit: 6);
  for (final Product p in page.items) {
    final String? url = p.primaryImageUrl;
    if (url != null) return url;
  }
  return null;
});

/// Gender and shape options inside one category, for the category sheet and
/// the category list's quick filters.
///
/// Derived from a sample of the category (the API has no facets endpoint, see
/// [CatalogFacets]), so an option is only offered when at least one product
/// in the category has it.
final categoryFacetsProvider = FutureProvider.family<CatalogFacets, String>((
  Ref ref,
  String slug,
) async {
  final Paginated<Product> page = await ref
      .watch(catalogRepositoryProvider)
      .listProducts(
        filters: ProductFilters(categorySlug: slug),
        limit: _facetSampleSize,
      );
  return facetsFrom(page);
});

/// How many products match [ProductFilters], for the filter page's
/// "Show N results" button. One product is fetched; `total` is the answer.
final matchCountProvider = FutureProvider.family<int, ProductFilters>((
  Ref ref,
  ProductFilters filters,
) async {
  final Paginated<Product> page = await ref
      .watch(catalogRepositoryProvider)
      .listProducts(filters: filters, limit: 1);
  return page.total;
}, isAutoDispose: true);

/// Published customer testimonials for the home screen.
final FutureProvider<List<Testimonial>> testimonialsProvider =
    FutureProvider<List<Testimonial>>(
      (Ref ref) => ref.watch(catalogRepositoryProvider).testimonials(),
    );

/// The shop's delivery settings, for the product page's delivery card.
final FutureProvider<DeliveryInfo> deliveryInfoProvider =
    FutureProvider<DeliveryInfo>(
      (Ref ref) => ref.watch(catalogRepositoryProvider).deliveryInfo(),
    );

/// `GET /products/:slug`. Auto-disposed: one entry per product the user opens
/// would otherwise accumulate for the life of the session.
// NOTE: the `*ProviderFamily` types are not exported by `flutter_riverpod`
// (they are annotated `@publicInMisc`), so family providers are declared with
// an inferred type rather than an explicit annotation.
final productBySlugProvider = FutureProvider.family<Product, String>(
  (Ref ref, String slug) =>
      ref.watch(catalogRepositoryProvider).productBySlug(slug),
  isAutoDispose: true,
);

/// `GET /products/:id/related`. Keyed by product **id** — the route parses a
/// UUID and rejects a slug.
final relatedProductsProvider = FutureProvider.family<List<Product>, String>(
  (Ref ref, String productId) =>
      ref.watch(catalogRepositoryProvider).relatedProducts(productId),
  isAutoDispose: true,
);

/// `GET /products/:productId/reviews`. Keyed by product **id** (UUID route).
final productReviewsProvider = FutureProvider.family<ProductReviews, String>(
  (Ref ref, String productId) =>
      ref.watch(catalogRepositoryProvider).productReviews(productId),
  isAutoDispose: true,
);

/// `GET /categories/:slug`.
final categoryBySlugProvider = FutureProvider.family<Category, String>(
  (Ref ref, String slug) =>
      ref.watch(catalogRepositoryProvider).categoryBySlug(slug),
  isAutoDispose: true,
);

/// The distinct values offered by the filter sheet for brand, shape, gender
/// and material.
///
/// **There is no facets endpoint.** `apps/api` exposes no way to ask for the
/// distinct values of a column, so these are derived from a sample — one page
/// of the catalogue at the API's maximum `limit` of 100. The storefront does
/// the same thing and then also *filters* in the browser over those 100 rows;
/// this slice only borrows the option list. Selecting an option still sends
/// a query parameter and re-queries the server, so filtering is never applied
/// to a partial page. Categories are exempt: `GET /categories` is complete
/// and authoritative, so the category facet is too.
///
/// The consequence to be honest about: a brand that appears only on product
/// 101 will not be offered as a filter option until the catalogue is paged
/// through. See the slice report — this wants a `GET /products/facets`.
class CatalogFacets {
  const CatalogFacets({
    required this.brands,
    required this.shapes,
    required this.genders,
    required this.materials,
    required this.sampleSize,
    required this.catalogueTotal,
  });

  final List<String> brands;
  final List<String> shapes;
  final List<String> genders;
  final List<String> materials;

  /// How many products the options were derived from.
  final int sampleSize;

  /// How many active products exist in total.
  final int catalogueTotal;

  /// True when the sample did not cover the whole catalogue, and the option
  /// lists are therefore incomplete.
  bool get isPartial => catalogueTotal > sampleSize;

  static const CatalogFacets empty = CatalogFacets(
    brands: <String>[],
    shapes: <String>[],
    genders: <String>[],
    materials: <String>[],
    sampleSize: 0,
    catalogueTotal: 0,
  );
}

/// Maximum `limit` the API accepts (`ProductQueryDto`).
const int _facetSampleSize = 100;

final FutureProvider<CatalogFacets> catalogFacetsProvider =
    FutureProvider<CatalogFacets>((Ref ref) async {
      final Paginated<Product> page = await ref
          .watch(catalogRepositoryProvider)
          .listProducts(limit: _facetSampleSize);
      return facetsFrom(page);
    });

/// The option lists a page of products supports.
CatalogFacets facetsFrom(Paginated<Product> page) => CatalogFacets(
  brands: _distinct(page.items.map((Product p) => p.brand)),
  shapes: _distinct(page.items.map((Product p) => p.frameShape)),
  genders: _distinct(page.items.map((Product p) => p.gender)),
  materials: _distinct(page.items.map((Product p) => p.frameMaterial)),
  sampleSize: page.items.length,
  catalogueTotal: page.total,
);

/// Distinct, sorted values, grouped case-insensitively.
///
/// The catalogue is not clean — the seed alone carries both "Metal" and
/// "metal". Two rows that each filter out the other's products is a worse
/// answer than one row that filters neither perfectly, and the API's `eq`
/// comparison is case-sensitive, so the first spelling seen is the one sent.
List<String> _distinct(Iterable<String?> values) {
  final Map<String, String> seen = <String, String>{};
  for (final String? raw in values) {
    final String? value = raw?.trim();
    if (value == null || value.isEmpty) continue;
    seen.putIfAbsent(value.toLowerCase(), () => value);
  }
  final List<String> out = seen.values.toList();
  out.sort((String a, String b) => a.toLowerCase().compareTo(b.toLowerCase()));
  return out;
}
