import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/catalog/domain/delivery_info.dart';
import 'package:optex_mobile/features/catalog/domain/product.dart';
import 'package:optex_mobile/features/catalog/domain/testimonial.dart';
import 'package:optex_mobile/features/catalog/state/catalog_providers.dart';
import 'package:optex_mobile/features/catalog/ui/home_screen.dart';

import 'support/catalog_fakes.dart';

/// The home screen and the category sheet it opens: every section from real
/// data, curated rows left out when nothing is curated, and the sheet's
/// choices landing on a list with the filter preset.
void main() {
  group('home data rules', () {
    test('initials come from the first and last word', () {
      expect(initialsOf('Wanjiru Kamau Njoroge'), 'WN');
      expect(initialsOf('amina'), 'A');
      expect(initialsOf('  '), '');
      expect(initialsOf(null), '');
    });

    test('a testimonial without a quote or a name is dropped', () {
      expect(
        Testimonial.fromJson(<String, dynamic>{'name': 'A', 'quote': ''}),
        isNull,
      );
      expect(
        Testimonial.fromJson(<String, dynamic>{'name': '', 'quote': 'Great'}),
        isNull,
      );
      final Testimonial? t = Testimonial.fromJson(<String, dynamic>{
        'id': '1',
        'name': 'Achieng Otieno',
        'quote': 'Lovely service',
        'rating': 9,
        'location': 'Kisumu',
      });
      expect(t?.rating, 5);
      expect(t?.initials, 'AO');
    });

    test('curated rows keep only what is actually flagged', () {
      final List<Product> items = <Product>[
        fakeProduct('1', featured: true),
        fakeProduct('2'),
      ];
      expect(
        curatedOnly(
          items,
          (Product p) => p.isFeatured,
        ).map((Product p) => p.id),
        <String>['1'],
      );
      expect(
        curatedOnly(<Product>[fakeProduct('3')], (Product p) => p.isFeatured),
        isEmpty,
      );
    });

    test('delivery options carry no invented figures', () {
      final DeliveryInfo none = DeliveryInfo.fromJson(<String, dynamic>{});
      expect(none.flatFeeKes, isNull);
      expect(none.freeOverKes, isNull);
      expect(none.pickupInStore, isFalse);
      final DeliveryInfo some = DeliveryInfo.fromJson(<String, dynamic>{
        'flatFeeKes': 300,
        'freeOverKes': 5000,
        'pickupInStore': true,
      });
      expect(some.flatFeeKes, 300);
      expect(some.freeOverKes, 5000);
      expect(some.pickupInStore, isTrue);
    });
  });

  Widget routed(FakeCatalogRepository repo) {
    final GoRouter router = GoRouter(
      routes: <RouteBase>[
        GoRoute(
          path: '/',
          builder: (BuildContext context, GoRouterState state) =>
              const HomeScreen(),
        ),
        GoRoute(
          path: '/category/:slug',
          builder: (BuildContext context, GoRouterState state) =>
              Scaffold(body: Text('landed ${state.uri}')),
        ),
      ],
    );
    return ProviderScope(
      overrides: catalogOverrides(repo).cast(),
      child: MaterialApp.router(theme: AppTheme.light, routerConfig: router),
    );
  }

  testWidgets('fits a 375pt phone, signed out, with only real sections', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    final FakeCatalogRepository repo = FakeCatalogRepository(
      quotes: <Testimonial>[
        Testimonial.fromJson(<String, dynamic>{
          'id': 't1',
          'name': 'Achieng Otieno',
          'quote': 'Quick eye test and the frames were ready the same week.',
          'rating': 5,
          'location': 'Kisumu',
        })!,
      ],
    );
    await tester.pumpWidget(routed(repo));
    await settle(tester);

    expect(tester.takeException(), isNull);
    expect(find.text('Karibu to Optex'), findsOneWidget);
    expect(find.text('Shop by category'), findsOneWidget);
    expect(find.text('Eyeglasses'), findsOneWidget);

    // The full-width banner puts the product rows below the fold.
    await tester.scrollUntilVisible(
      find.text('New in'),
      300,
      scrollable: find.byType(Scrollable).first,
    );
    await settle(tester);
    expect(tester.takeException(), isNull);
    expect(find.text('New in'), findsOneWidget);
    // Nothing in the fake catalogue is flagged, so neither curated row shows.
    expect(find.text('Trending now'), findsNothing);
    expect(find.text('Our picks'), findsNothing);

    await tester.scrollUntilVisible(
      find.text('What our customers say'),
      300,
      scrollable: find.byType(Scrollable).first,
    );
    await settle(tester);
    expect(tester.takeException(), isNull);
    expect(find.text('Book an eye test'), findsOneWidget);
    expect(find.text('Visit a branch'), findsOneWidget);
    expect(find.textContaining('Achieng Otieno'), findsOneWidget);
  });

  testWidgets('a frame in two rows only flies its Hero from the first', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    final FakeCatalogRepository repo = FakeCatalogRepository(
      products: <Product>[
        fakeProduct('1', featured: true, trending: true),
        fakeProduct('2', featured: true),
      ],
    );
    await tester.pumpWidget(routed(repo));
    await settle(tester);
    await tester.scrollUntilVisible(
      find.text('Our picks'),
      300,
      scrollable: find.byType(Scrollable).first,
    );
    await settle(tester);

    // Would throw on the duplicate tag if both rows built a Hero for '1'.
    expect(tester.takeException(), isNull);
    expect(find.text('Trending now'), findsOneWidget);
  });

  testWidgets('the category sheet opens the list with the choice preset', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    await tester.pumpWidget(routed(FakeCatalogRepository()));
    await settle(tester);

    await tester.tap(find.text('Eyeglasses'));
    await settle(tester);

    expect(tester.takeException(), isNull);
    expect(find.text('Who is it for?'), findsOneWidget);
    expect(find.text('Frame shape'), findsOneWidget);
    expect(find.text('See all Eyeglasses'), findsOneWidget);

    await tester.tap(find.text('Women'));
    await settle(tester);
    expect(
      find.text('landed /category/eyeglasses?gender=Women'),
      findsOneWidget,
    );
  });

  testWidgets('"See all" clears any filters left on the list', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    await tester.pumpWidget(routed(FakeCatalogRepository()));
    await settle(tester);

    await tester.tap(find.text('Eyeglasses'));
    await settle(tester);
    await tester.tap(find.text('See all Eyeglasses'));
    await settle(tester);
    expect(find.text('landed /category/eyeglasses?all=1'), findsOneWidget);
  });
}
