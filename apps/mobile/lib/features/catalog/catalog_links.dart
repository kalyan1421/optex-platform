import '../../core/router/routes.dart';
import 'domain/product_filters.dart';

/// Links into a product list with filters already chosen, and the parsing of
/// them back out.
///
/// Paths always come from [Routes]; only the query string is built here. A
/// link that carries any preset replaces the list's filters outright, so the
/// customer lands on exactly what the tile or chip promised. A link with no
/// preset leaves the list as it was (same filters, same scroll), which is what
/// coming back to a list should feel like.
class ListPreset {
  const ListPreset({
    this.categorySlug,
    this.gender,
    this.shape,
    this.sort,
    this.link = '',
  });

  final String? categorySlug;
  final String? gender;
  final String? shape;
  final ProductSortOption? sort;

  /// The query it came from. A list that is already open is given its preset
  /// again on every rebuild; a different [link] is what makes it a new one.
  final String link;

  static const String _category = 'category';
  static const String _gender = 'gender';
  static const String _shape = 'shape';
  static const String _sort = 'sort';

  /// Marks a preset that clears every filter ("See everything").
  static const String _all = 'all';

  /// The preset in [query], or null when the link carries none.
  static ListPreset? fromQuery(Map<String, String> query) {
    String? read(String key) {
      final String? v = query[key]?.trim();
      return v == null || v.isEmpty ? null : v;
    }

    final bool any = <String>[
      _category,
      _gender,
      _shape,
      _sort,
      _all,
    ].any(query.containsKey);
    if (!any) return null;

    final String? sortValue = read(_sort);
    return ListPreset(
      categorySlug: read(_category),
      gender: read(_gender),
      shape: read(_shape),
      sort: ProductSortOption.values
          .where((ProductSortOption s) => s.apiValue == sortValue)
          .firstOrNull,
      link: Uri(queryParameters: query).query,
    );
  }

  /// The filters this preset stands for. [lockedCategorySlug] wins over any
  /// category in the link, because a category screen cannot leave its
  /// category.
  ProductFilters toFilters({String? lockedCategorySlug}) => ProductFilters(
    categorySlug: lockedCategorySlug ?? categorySlug,
    gender: gender,
    shape: shape,
    sort: sort ?? ProductSortOption.newest,
  );

  Map<String, String> _toQuery({String? all}) => <String, String>{
    _category: ?categorySlug,
    _gender: ?gender,
    _shape: ?shape,
    _sort: ?sort?.apiValue,
    _all: ?all,
  };
}

/// `/shop`, optionally preset. With no arguments it is the plain shop link,
/// which keeps whatever the shop list already had. [everything] clears any
/// filters it was left with: "See all" and "Browse frames" mean every frame,
/// not the last shape somebody looked at. Each of those links is its own
/// address, or tapping one with the shop still open behind the bag would be
/// the address already showing, and change nothing.
String shopLocation({
  String? categorySlug,
  String? gender,
  String? shape,
  ProductSortOption? sort,
  bool everything = false,
}) {
  final Map<String, String> query = ListPreset(
    categorySlug: categorySlug,
    gender: gender,
    shape: shape,
    sort: sort,
  )._toQuery(all: everything ? '${++_everything}' : null);
  return Uri(
    path: Routes.shop,
    queryParameters: query.isEmpty ? null : query,
  ).toString();
}

/// `/category/<slug>` with an optional gender or shape preset. [everything]
/// clears any filters the list was left with, for "See everything".
String categoryLocation(
  String slug, {
  String? gender,
  String? shape,
  bool everything = false,
}) {
  final Map<String, String> query = ListPreset(
    gender: gender,
    shape: shape,
  )._toQuery(all: everything ? '1' : null);
  return Uri(
    path: Routes.categoryOf(slug),
    queryParameters: query.isEmpty ? null : query,
  ).toString();
}

int _everything = 0;
