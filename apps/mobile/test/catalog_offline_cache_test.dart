import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/models/paginated.dart';
import 'package:optex_mobile/core/network/api_client.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/features/catalog/data/catalog_repository.dart';
import 'package:optex_mobile/features/catalog/domain/product.dart';
import 'package:optex_mobile/features/catalog/domain/product_filters.dart';
import 'package:optex_mobile/features/engagement/data/offline_cache.dart';

import 'support/fake_http.dart';

/// Catalogue offline fallback (SPEC-11 P0-12).
///
/// Live responses are mirrored into the cache; when the network is down the
/// last copy is served, within its max-age. A server error is NOT a reason to
/// serve the cache — that would hide a real fault behind stale data.

/// Answers every request with [body], or fails like a dropped connection.
class _JsonAdapter implements HttpClientAdapter {
  _JsonAdapter(this.body);

  Object body;
  bool offline = false;
  int status = 200;
  int calls = 0;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<List<int>>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    calls++;
    if (offline) {
      throw DioException.connectionError(
        requestOptions: options,
        reason: 'test: offline',
      );
    }
    return ResponseBody.fromString(
      jsonEncode(status >= 400 ? <String, dynamic>{'message': 'boom'} : body),
      status,
      headers: <String, List<String>>{
        Headers.contentTypeHeader: <String>[Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

Map<String, dynamic> _product(String slug) => <String, dynamic>{
  'id': '00000000-0000-0000-0000-00000000000$slug',
  'slug': slug,
  'name': 'Frame $slug',
  'sku': 'SKU-$slug',
  'price_kes': 12000,
  'images': <String>[],
  'is_active': true,
};

void main() {
  late _JsonAdapter adapter;
  late OfflineCache cache;
  late CatalogRepository repo;

  setUp(() {
    adapter = _JsonAdapter(<String, dynamic>{
      'data': <Object>[_product('1'), _product('2')],
      'page': 1,
      'pageSize': 20,
      'total': 2,
    });
    final ApiClient api = ApiClient(tokens: NoTokens());
    api.raw.httpClientAdapter = adapter;
    // No sqflite on the test host: the cache runs in its in-memory mode.
    cache = OfflineCache(databaseName: 'catalog_test.db');
    repo = CatalogRepository(api, cache: cache);
  });

  test('first page is served from cache when offline', () async {
    final Paginated<Product> live = await repo.listProducts();
    expect(live.items.map((Product p) => p.slug), <String>['1', '2']);

    adapter.offline = true;
    final Paginated<Product> cached = await repo.listProducts();
    expect(cached.items.map((Product p) => p.slug), <String>['1', '2']);
  });

  test('a filtered list is never cached, so offline it fails', () async {
    const ProductFilters filters = ProductFilters(brand: 'Ray-Ban');
    await repo.listProducts(filters: filters);

    adapter.offline = true;
    await expectLater(
      repo.listProducts(filters: filters),
      throwsA(
        isA<ApiException>().having(
          (ApiException e) => e.isNetwork,
          'isNetwork',
          isTrue,
        ),
      ),
    );
  });

  test('a server error is surfaced, not papered over with cache', () async {
    await repo.listProducts();

    adapter.status = 500;
    await expectLater(
      repo.listProducts(),
      throwsA(
        isA<ApiException>().having(
          (ApiException e) => e.statusCode,
          'statusCode',
          500,
        ),
      ),
    );
  });

  test('product detail falls back to its cached copy', () async {
    adapter.body = _product('7');
    final Product live = await repo.productBySlug('7');
    expect(live.name, 'Frame 7');

    adapter.offline = true;
    final Product cached = await repo.productBySlug('7');
    expect(cached.name, 'Frame 7');
  });

  test('offline with nothing cached is still a network error', () async {
    adapter.offline = true;
    await expectLater(
      repo.productBySlug('missing'),
      throwsA(isA<ApiException>()),
    );
  });
}
