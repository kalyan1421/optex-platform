import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/catalog/domain/review.dart';
import 'package:optex_mobile/features/catalog/ui/widgets/product_image.dart';

void main() {
  test('parses the public reviews payload (ProductReviewsResponseDto)', () {
    final ProductReviews r = ProductReviews.fromJson(<String, dynamic>{
      'reviews': <Object>[
        <String, dynamic>{
          'id': 'r1',
          'rating': 4,
          'body': 'Light and clear',
          'status': 'approved',
          'admin_reply': null,
          'verified_purchase': true,
          'created_at': '2026-11-02T10:00:00Z',
        },
      ],
      'aggregate': <String, dynamic>{'averageRating': 4.5, 'count': 12},
    });
    expect(r.count, 12);
    expect(r.averageRating, 4.5);
    expect(r.reviews.single.verifiedPurchase, isTrue);
    expect(r.reviews.single.adminReply, isNull);
    expect(r.reviews.single.createdAt, isNotNull);
  });

  test('no reviews: null average, zero count', () {
    final ProductReviews r = ProductReviews.fromJson(<String, dynamic>{
      'reviews': <Object>[],
      'aggregate': <String, dynamic>{'averageRating': null, 'count': 0},
    });
    expect(r.reviews, isEmpty);
    expect(r.averageRating, isNull);
  });

  test('images decode at drawn size, bucketed, never for unbounded boxes', () {
    expect(decodeWidthFor(170, 3), 512);
    expect(decodeWidthFor(double.infinity, 3), isNull);
    expect(decodeWidthFor(0, 2), isNull);
  });
}
