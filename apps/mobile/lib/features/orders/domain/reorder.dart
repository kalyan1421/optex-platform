import '../../support/request_ids.dart';

/// Result of `POST /orders/:id/reorder` ("Buy again", SPEC-06 R10).
///
/// Mirrors `ReorderResultView` in `apps/api/src/modules/orders/reorder.service.ts`.
/// The returned cart itself is not parsed here — it belongs to the commerce
/// slice, which re-fetches it through the reorder hook.
class ReorderResult {
  const ReorderResult({
    required this.added,
    required this.unavailable,
    this.repeatInCart,
  });

  /// Order lines put back in the cart (fully or partly).
  final int added;
  final List<ReorderUnavailable> unavailable;

  /// Set only when the server had added all of it before (the same
  /// `requestId`): whether any of it is still in the cart.
  final bool? repeatInCart;

  factory ReorderResult.fromJson(Map<String, dynamic> json) => ReorderResult(
    added: (json['added'] as num?)?.toInt() ?? 0,
    unavailable: (json['unavailable'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<String, dynamic>>()
        .map(ReorderUnavailable.fromJson)
        .toList(growable: false),
    repeatInCart: repeatInCartFromJson(json),
  );

  /// One customer-facing sentence for the snackbar.
  String get summary {
    final String addedPart = added == 0
        ? 'Nothing from this order could be added to your cart.'
        : '$added item${added == 1 ? '' : 's'} added to your cart.';
    if (unavailable.isEmpty) return addedPart;
    // A retired lens option does not stop the frame: it is in the cart
    // without lenses, so it is reported apart from the lines left out.
    final List<ReorderUnavailable> lensless = unavailable
        .where((ReorderUnavailable u) => u.isLensUnavailable)
        .toList();
    final List<ReorderUnavailable> missing = unavailable
        .where((ReorderUnavailable u) => !u.isLensUnavailable)
        .toList();
    final StringBuffer out = StringBuffer(addedPart);
    if (missing.isNotEmpty) {
      out.write(
        ' Not added: '
        '${missing.map((ReorderUnavailable u) => u.label).join(', ')}.',
      );
    }
    if (lensless.isNotEmpty) {
      out.write(
        ' Added without lenses: '
        '${lensless.map((ReorderUnavailable u) => u.name).join(', ')}'
        ' — those lenses are no longer offered. Use "Change lenses" in '
        'your cart to choose new ones.',
      );
    }
    return out.toString();
  }
}

/// A line the reorder could not fully restore.
class ReorderUnavailable {
  const ReorderUnavailable({
    required this.productId,
    required this.name,
    required this.reason,
    required this.requested,
    required this.added,
  });

  final String productId;
  final String name;

  /// `discontinued` | `out_of_stock` | `limited_stock` | `lens_unavailable`
  /// (the frame was added, but its stored lens option has been retired).
  final String reason;
  final int requested;
  final int added;

  bool get isLensUnavailable => reason == 'lens_unavailable';

  String get label => switch (reason) {
    'lens_unavailable' => '$name (added without lenses)',
    'limited_stock' => '$name (only $added of $requested in stock)',
    'out_of_stock' => '$name (out of stock)',
    _ => '$name (no longer available)',
  };

  factory ReorderUnavailable.fromJson(Map<String, dynamic> json) =>
      ReorderUnavailable(
        productId: json['productId'] as String? ?? '',
        name: json['name'] as String? ?? 'Item',
        reason: json['reason'] as String? ?? 'discontinued',
        requested: (json['requested'] as num?)?.toInt() ?? 0,
        added: (json['added'] as num?)?.toInt() ?? 0,
      );
}
