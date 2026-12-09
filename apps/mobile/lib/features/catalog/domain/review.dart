import 'json.dart';

/// One approved review, from `GET /products/:productId/reviews` (`ReviewDto`).
///
/// The public payload carries no author name by design — the API keeps
/// customer names out of it — so the UI attributes every review to "an OPTEX
/// customer" and shows the server's `verified_purchase` flag instead.
class ProductReview {
  const ProductReview({
    required this.id,
    required this.rating,
    required this.verifiedPurchase,
    this.body,
    this.adminReply,
    this.createdAt,
  });

  final String id;
  final int rating;
  final String? body;
  final String? adminReply;
  final bool verifiedPurchase;
  final DateTime? createdAt;

  factory ProductReview.fromJson(Map<String, dynamic> json) => ProductReview(
    id: asString(json['id']),
    rating: (asNumOrNull(json['rating']) ?? 0).toInt().clamp(0, 5),
    body: asStringOrNull(json['body']),
    adminReply: asStringOrNull(json['admin_reply']),
    verifiedPurchase: json['verified_purchase'] == true,
    createdAt: json['created_at'] is String
        ? DateTime.tryParse(json['created_at'] as String)?.toLocal()
        : null,
  );
}

/// The list plus the trigger-maintained aggregate (`ProductReviewsResponseDto`).
class ProductReviews {
  const ProductReviews({
    required this.reviews,
    required this.averageRating,
    required this.count,
  });

  final List<ProductReview> reviews;
  final double? averageRating;
  final int count;

  factory ProductReviews.fromJson(Map<String, dynamic> json) {
    final Object? aggregate = json['aggregate'];
    final Map<String, dynamic> agg = aggregate is Map<String, dynamic>
        ? aggregate
        : const <String, dynamic>{};
    final List<ProductReview> reviews = asObjectList(json['reviews'])
        .map(ProductReview.fromJson)
        .toList(growable: false);
    return ProductReviews(
      reviews: reviews,
      averageRating: asNumOrNull(agg['averageRating'])?.toDouble(),
      count: asNumOrNull(agg['count'])?.toInt() ?? reviews.length,
    );
  }
}
