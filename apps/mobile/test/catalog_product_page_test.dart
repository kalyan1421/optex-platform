import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/catalog/domain/product.dart';
import 'package:optex_mobile/features/catalog/domain/rating_histogram.dart';
import 'package:optex_mobile/features/catalog/domain/review.dart';
import 'package:optex_mobile/features/catalog/state/add_to_cart.dart';
import 'package:optex_mobile/features/catalog/ui/product_screen.dart';

import 'support/catalog_fakes.dart';

ProductReview _review(String id, int rating) => ProductReview(
  id: id,
  rating: rating,
  verifiedPurchase: rating >= 4,
  body: 'Fits well, light on the nose.',
);

/// The product page: every section from real data at phone width, the
/// histogram counted from the returned reviews, and the bar at the foot —
/// which only says "added" when the item really is in the bag.
void main() {
  group('RatingHistogram', () {
    test('counts each star rating from the returned reviews', () {
      final RatingHistogram h = RatingHistogram.from(<ProductReview>[
        _review('a', 5),
        _review('b', 5),
        _review('c', 4),
        _review('d', 1),
        _review('e', 9), // out of range: ignored
      ]);
      expect(h.sampleSize, 4);
      expect(h.countFor(5), 2);
      expect(h.countFor(3), 0);
      expect(h.shareFor(5), 0.5);
      expect(h.countFor(0), 0);
    });

    test('an empty list is an empty histogram, not a divide by zero', () {
      final RatingHistogram h = RatingHistogram.from(const <ProductReview>[]);
      expect(h.isEmpty, isTrue);
      expect(h.shareFor(5), 0);
    });
  });

  FakeCatalogRepository repoWith({int stock = 2}) => FakeCatalogRepository(
    products: <Product>[
      fakeProduct('1', stock: stock),
      fakeProduct('2'),
      fakeProduct('3'),
    ],
    reviews: ProductReviews(
      reviews: <ProductReview>[_review('a', 5), _review('b', 4)],
      averageRating: 4.5,
      count: 12,
    ),
  );

  testWidgets('fits a 375pt phone with every section from real data', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    await tester.pumpWidget(
      catalogApp(
        catalogOverrides(repoWith(), whatsapp: '254700000000'),
        const ProductScreen(slug: 'frame-1'),
      ),
    );
    await settle(tester);

    expect(tester.takeException(), isNull);
    expect(
      find.descendant(
        of: find.byType(CustomScrollView),
        matching: find.text('Classic Acetate Frame Number 1 in Midnight Navy'),
      ),
      findsOneWidget,
    );
    expect(find.text('Ask on WhatsApp'), findsOneWidget);
    expect(find.text('Compare'), findsOneWidget);
    // Not in the try-on manifest: no try-on anywhere, and the bar offers
    // the frame on its own instead.
    expect(find.text('Try on'), findsNothing);
    expect(find.text('Add frame only'), findsOneWidget);
    expect(find.text('Choose lenses'), findsOneWidget);

    await tester.scrollUntilVisible(
      find.text('Free collection from any Optex branch'),
      300,
      scrollable: find.byType(Scrollable).first,
    );
    await settle(tester);
    expect(find.text('Delivered to your door for KSh 300'), findsOneWidget);
    expect(
      find.text('Free delivery on orders of KSh 5,000 or more'),
      findsOneWidget,
    );

    await tester.scrollUntilVisible(
      find.text('Bars show the latest 2 reviews.'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await settle(tester);
    expect(tester.takeException(), isNull);
    // Bars come from the two returned reviews; the note says so because the
    // aggregate counts twelve.
    expect(find.bySemanticsLabel('5 stars, 1 review'), findsOneWidget);
    expect(find.bySemanticsLabel('3 stars, 0 reviews'), findsOneWidget);
    expect(find.text('Bars show the latest 2 reviews.'), findsOneWidget);
  });

  testWidgets('the name moves into the app bar once it scrolls away', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    await tester.pumpWidget(
      catalogApp(
        catalogOverrides(repoWith()),
        const ProductScreen(slug: 'frame-1'),
      ),
    );
    await settle(tester);

    AnimatedOpacity title() => tester.widget<AnimatedOpacity>(
      find.ancestor(
        of: find.descendant(
          of: find.byType(AppBar),
          matching: find.textContaining('Classic Acetate'),
        ),
        matching: find.byType(AnimatedOpacity),
      ),
    );
    expect(title().opacity, 0);

    await tester.drag(find.byType(CustomScrollView), const Offset(0, -500));
    await settle(tester);
    expect(title().opacity, 1);
  });

  testWidgets('a frame in the try-on manifest offers Try on in the bar', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    await tester.pumpWidget(
      catalogApp(
        catalogOverrides(repoWith(), tryOnSlugs: <String>{'frame-1'}),
        const ProductScreen(slug: 'frame-1'),
      ),
    );
    await settle(tester);

    expect(tester.takeException(), isNull);
    expect(find.text('Try on'), findsNWidgets(2)); // chip + bar
    expect(find.text('Add frame only'), findsNothing);
  });

  testWidgets('out of stock: the page stays, the buttons do not work', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    await tester.pumpWidget(
      catalogApp(
        catalogOverrides(repoWith(stock: 0)),
        const ProductScreen(slug: 'frame-1'),
      ),
    );
    await settle(tester);

    expect(tester.takeException(), isNull);
    final FilledButton primary = tester.widget<FilledButton>(
      find.ancestor(
        of: find.text('Out of stock').last,
        matching: find.byType(FilledButton),
      ),
    );
    expect(primary.onPressed, isNull);
  });

  testWidgets('signed in, "Add frame only" adds and confirms', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    final List<AddToCartIntent> added = <AddToCartIntent>[];
    await tester.pumpWidget(
      catalogApp(
        catalogOverrides(
          repoWith(),
          signedIn: true,
          handler: (AddToCartIntent i) async => added.add(i),
        ),
        const ProductScreen(slug: 'frame-1'),
      ),
    );
    await settle(tester);

    await tester.tap(find.text('Add frame only'));
    await settle(tester);

    expect(added.single.productId, '1');
    expect(added.single.lens, isNull);
    expect(find.text('Added to your bag'), findsOneWidget);
    expect(find.text('View bag'), findsOneWidget);
  });

  testWidgets('signed out, adding does not claim the item is in the bag', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    final List<AddToCartIntent> parked = <AddToCartIntent>[];
    await tester.pumpWidget(
      catalogApp(
        catalogOverrides(
          repoWith(),
          // The real handler parks the intent and opens sign-in.
          handler: (AddToCartIntent i) async => parked.add(i),
        ),
        const ProductScreen(slug: 'frame-1'),
      ),
    );
    await settle(tester);

    await tester.tap(find.text('Add frame only'));
    await settle(tester);

    expect(parked, hasLength(1));
    expect(find.text('Added to your bag'), findsNothing);
  });
}
