import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/catalog/domain/product.dart';
import 'package:optex_mobile/features/catalog/ui/widgets/web_try_on_link.dart';
import 'package:optex_mobile/features/clinical/domain/appointment.dart';

/// Wave 4: holiday closures on the slots response and the web try-on link.
void main() {
  group('SlotAvailability.closedReason', () {
    test('is read from the slots response', () {
      final SlotAvailability a = SlotAvailability.fromJson(<String, dynamic>{
        'branchId': 'b1',
        'date': '2026-12-25',
        'slots': <String>[],
        'slotMinutes': 30,
        'closedReason': 'Christmas Day',
        'closures': <Map<String, dynamic>>[],
      });
      expect(a.isEmpty, isTrue);
      expect(a.closedReason, 'Christmas Day');
    });

    test('is null for an older API or an ordinary day', () {
      final SlotAvailability a = SlotAvailability.fromJson(<String, dynamic>{
        'branchId': 'b1',
        'date': '2026-12-21',
        'slots': <String>['09:00'],
      });
      expect(a.closedReason, isNull);
    });
  });

  group('WebTryOnLink', () {
    test('points at the storefront /try-on page for the slug', () {
      final Uri uri = WebTryOnLink.uriFor('classic aviator&x');
      expect(uri.path, '/try-on');
      expect(uri.queryParameters['product'], 'classic aviator&x');
    });

    Product product(String? tryOn) => Product.fromJson(<String, dynamic>{
      'id': 'p1',
      'slug': 'frame-1',
      'name': 'Frame 1',
      'price_kes': 3500,
      'images': <String>[],
      'try_on_image_url': tryOn,
    });

    testWidgets('shows only for frames with a try-on asset', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Column(
              children: <Widget>[
                WebTryOnLink(product: product('/products/frame-1/tryon.webp')),
                WebTryOnLink(product: product(null)),
              ],
            ),
          ),
        ),
      );
      expect(
        find.byKey(const ValueKey<String>('web-try-on-link')),
        findsOneWidget,
      );
      expect(find.text('Try on'), findsOneWidget);
    });
  });
}
