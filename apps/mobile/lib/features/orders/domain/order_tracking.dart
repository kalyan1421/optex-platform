/// The tracking timeline, exactly as `GET /orders/:id/tracking` returns it.
///
/// SPEC-11 P0-5 is explicit: "no client-side status inference". So there is no
/// status→stage map anywhere in this app — `completed` and `current` are the
/// server's booleans and are rendered verbatim. If the API lights no stage
/// (which is what `pending_payment` and `cancelled` do), the UI says so rather
/// than guessing a position.
///
/// SPEC-12 A: each stage also carries `at`, the real time the order first
/// reached it (from the server's status history), and the response carries the
/// full `history`. A stage with no `at` shows no date — never an invented one.
library;

import '../../clinical/domain/nairobi_time.dart';

/// Parses an ISO-8601 instant; null for anything missing or malformed.
DateTime? _parseInstant(Object? raw) =>
    raw is String && raw.isNotEmpty ? DateTime.tryParse(raw)?.toUtc() : null;

/// `9 Dec 2026, 2:05 PM` in Nairobi time — the stamp under a reached stage.
String formatStageStamp(DateTime instant) =>
    '${formatShortDate(instant)}, '
    '${formatSlotLabel(timeKeyOf(nairobiWallClock(instant)))}';

/// One status the order entered (`history[]` on the tracking response).
class OrderStatusHistoryEntry {
  const OrderStatusHistoryEntry({required this.status, required this.at});

  final String status;
  final DateTime at;

  /// Null when the entry has no parseable time (it is then dropped).
  static OrderStatusHistoryEntry? tryFromJson(Map<String, dynamic> json) {
    final DateTime? at = _parseInstant(json['at']);
    final String? status = json['status'] as String?;
    if (at == null || status == null || status.isEmpty) return null;
    return OrderStatusHistoryEntry(status: status, at: at);
  }
}

/// One stage of the timeline (`TrackingStageView`).
class TrackingStage {
  const TrackingStage({
    required this.key,
    required this.label,
    required this.completed,
    required this.current,
    this.at,
  });

  /// `received` | `processing` | `dispatched` | `delivered`. Kept as a string
  /// rather than an enum so an added stage renders instead of crashing.
  final String key;
  final String label;
  final bool completed;
  final bool current;

  /// When the order first reached this stage (UTC). Null when not reached, or
  /// when the server has no record of it (older API, or a skipped stage).
  final DateTime? at;

  factory TrackingStage.fromJson(Map<String, dynamic> json) => TrackingStage(
    key: json['key'] as String? ?? '',
    label: json['label'] as String? ?? '',
    completed: json['completed'] as bool? ?? false,
    current: json['current'] as bool? ?? false,
    at: _parseInstant(json['at']),
  );
}

/// Tracking response for one order (`OrderTrackingView`).
class OrderTracking {
  const OrderTracking({
    required this.orderId,
    required this.orderNumber,
    required this.status,
    required this.paymentStatus,
    required this.cancelled,
    required this.stages,
    this.history = const <OrderStatusHistoryEntry>[],
  });

  final String orderId;
  final String orderNumber;
  final String status;
  final String paymentStatus;
  final bool cancelled;
  final List<TrackingStage> stages;

  /// Every status the order entered, oldest first (empty on an older API).
  final List<OrderStatusHistoryEntry> history;

  /// When the order was cancelled, from [history]; null if it was not.
  DateTime? get cancelledAt {
    for (final OrderStatusHistoryEntry e in history) {
      if (e.status == 'cancelled') return e.at;
    }
    return null;
  }

  /// True when the server has lit nothing at all — an order awaiting payment,
  /// or a cancelled one. The screen explains the blank timeline from [status]
  /// instead of inventing a stage for it.
  bool get noStageReached => stages.every((TrackingStage s) => !s.completed);

  factory OrderTracking.fromJson(Map<String, dynamic> json) => OrderTracking(
    orderId: json['orderId'] as String? ?? '',
    orderNumber: json['orderNumber'] as String? ?? '',
    status: json['status'] as String? ?? 'unknown',
    paymentStatus: json['paymentStatus'] as String? ?? 'unknown',
    cancelled: json['cancelled'] as bool? ?? false,
    stages: (json['stages'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<String, dynamic>>()
        .map(TrackingStage.fromJson)
        .toList(),
    history: (json['history'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<String, dynamic>>()
        .map(OrderStatusHistoryEntry.tryFromJson)
        .whereType<OrderStatusHistoryEntry>()
        .toList(),
  );
}
