import '../../../core/models/paginated.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../../engagement/data/offline_cache.dart';
import '../domain/cancellation.dart';
import '../domain/order.dart';
import '../domain/order_tracking.dart';
import '../domain/reorder.dart';

/// Every orders call, in one place.
///
/// Paths are relative to the configured `/api` base (AGENTS.md), and every
/// request goes through [ApiClient] so auth, refresh, timeouts and
/// `ApiException` mapping are handled once rather than per screen.
///
/// Nothing here interprets the data. Repricing, eligibility and timeline
/// position are all server decisions; this layer only parses them.
class OrdersRepository {
  const OrdersRepository(this._api, {this._cache, this._customer});

  final ApiClient _api;

  /// Mirrors page 1 of the history for offline reading (SPEC-11 P0-12).
  /// Cleared on sign-out and account deletion, but not when a session ends by
  /// itself, so each copy also carries its customer's id: on a shared phone
  /// the next customer must not be shown the last one's orders.
  final OfflineCache? _cache;

  /// Who is signed in now. Null: nobody, and nothing is saved.
  final String? Function()? _customer;

  static String firstPageCacheKeyFor(String customer) =>
      'orders:v2:$customer:list:p1';

  /// How old a saved order list may be and still be shown offline. Statuses
  /// move, so this is a fallback for reading, not a source of truth — paying
  /// from it is re-checked server-side.
  static const Duration cacheMaxAge = Duration(hours: 24);

  static const String _orders = '/orders';

  /// `GET /orders` — the caller's own history, newest first.
  ///
  /// The API's envelope is `{ data, page, pageSize, total, totalPages }`; the
  /// core [Paginated] parser already accepts `data` alongside `items`.
  Future<Paginated<OrderSummary>> list({
    int page = 1,
    int pageSize = 20,
  }) async {
    // Read before asking: somebody else may be signed in by the time it answers.
    final String? customer = _customer?.call();
    final OfflineCache? cache = page == 1 && customer != null ? _cache : null;
    Map<String, dynamic> json;
    DateTime? savedAt;
    try {
      json = await _api.get<Map<String, dynamic>>(
        _orders,
        query: <String, dynamic>{'page': page, 'pageSize': pageSize},
      );
      await cache?.write(firstPageCacheKeyFor(customer!), json);
    } on ApiException catch (e) {
      if (!e.isNetwork || cache == null) rethrow;
      final CachedDocument? cached = await cache.read(
        firstPageCacheKeyFor(customer!),
        maxAge: cacheMaxAge,
      );
      if (cached == null) rethrow;
      json = cached.value;
      savedAt = cached.storedAt;
    }
    return Paginated<OrderSummary>.fromJson(
      json,
      OrderSummary.fromJson,
      savedAt: savedAt,
    );
  }

  /// `GET /orders/:id` — 404s rather than 403s when the order is not the
  /// caller's, so a missing order and someone else's look identical.
  Future<OrderDetail> detail(String orderId) async {
    final Map<String, dynamic> json = await _api.get<Map<String, dynamic>>(
      '$_orders/$orderId',
    );
    return OrderDetail.fromJson(json);
  }

  /// `GET /orders/:id/tracking` — the server-rendered stage timeline.
  Future<OrderTracking> tracking(String orderId) async {
    final Map<String, dynamic> json = await _api.get<Map<String, dynamic>>(
      '$_orders/$orderId/tracking',
    );
    return OrderTracking.fromJson(json);
  }

  /// `GET /orders/:id/cancellation` — eligibility plus the latest request.
  Future<CancellationStatus> cancellationStatus(String orderId) async {
    final Map<String, dynamic> json = await _api.get<Map<String, dynamic>>(
      '$_orders/$orderId/cancellation',
    );
    return CancellationStatus.fromJson(json);
  }

  /// `POST /orders/:id/cancellation` — asks; it does not cancel.
  ///
  /// The API rejects an ineligible order with 400 and a second pending request
  /// with 409, both carrying customer-safe copy. Those surface as
  /// `ApiException.message` and are shown as-is.
  Future<CancellationOutcome> requestCancellation(
    String orderId, {
    String? reason,
    String? reasonCode,
  }) async {
    final Map<String, dynamic> json = await _api.post<Map<String, dynamic>>(
      '$_orders/$orderId/cancellation',
      body: cancellationRequestBody(reason: reason, reasonCode: reasonCode),
    );
    return CancellationOutcome.fromJson(json);
  }

  /// `POST /orders/:id/reorder` — "Buy again" (SPEC-06 R10). Adds the
  /// order's still-available lines to the caller's cart; availability is the
  /// server's call and comes back in `unavailable`. The same [requestId] on
  /// every try adds them once (see `RequestIds`).
  Future<ReorderResult> reorder(
    String orderId, {
    required String requestId,
  }) async {
    final Map<String, dynamic> json = await _api.post<Map<String, dynamic>>(
      '$_orders/$orderId/reorder?requestId=$requestId',
    );
    return ReorderResult.fromJson(json);
  }
}
