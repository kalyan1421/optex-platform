import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/catalog/ui/search_screen.dart';
import 'package:optex_mobile/features/catalog/ui/widgets/product_card.dart';

import 'support/catalog_fakes.dart';

/// Search: what an empty box offers, results as the product list, and the
/// no-results state — at phone width.
void main() {
  testWidgets('an empty box offers the real categories and shapes', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    final FakeCatalogRepository repo = FakeCatalogRepository();
    await tester.pumpWidget(
      catalogApp(catalogOverrides(repo), const SearchScreen()),
    );
    await settle(tester);

    expect(tester.takeException(), isNull);
    expect(find.text('Browse by category'), findsOneWidget);
    expect(find.text('Eyeglasses'), findsOneWidget);
    expect(find.text('Sunglasses'), findsOneWidget);
    expect(find.text('Shop by shape'), findsOneWidget);
    expect(find.text('Cat-eye'), findsOneWidget);
    expect(repo.searchCalls, isEmpty);
  });

  testWidgets('the fill arrow searches for the category by name', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    final FakeCatalogRepository repo = FakeCatalogRepository();
    await tester.pumpWidget(
      catalogApp(catalogOverrides(repo), const SearchScreen()),
    );
    await settle(tester);

    await tester.tap(find.byTooltip('Search for Eyeglasses'));
    await settle(tester);
    expect(repo.searchCalls, <String>['Eyeglasses']);
  });

  testWidgets('typing shows results as product cards, debounced', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    final FakeCatalogRepository repo = FakeCatalogRepository();
    await tester.pumpWidget(
      catalogApp(catalogOverrides(repo), const SearchScreen()),
    );
    await settle(tester);

    await tester.enterText(find.byType(TextField), 'Clas');
    await tester.enterText(find.byType(TextField), 'Classic');
    await settle(tester);

    expect(tester.takeException(), isNull);
    expect(repo.searchCalls, <String>['Classic']);
    expect(find.byType(ProductCard), findsWidgets);
    expect(find.text('8 results'), findsOneWidget);
    // Search takes no filters or sort, so the bar is not offered.
    expect(find.text('Sort'), findsNothing);
  });

  testWidgets('no hits shows the search empty state', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    await tester.pumpWidget(
      catalogApp(
        catalogOverrides(FakeCatalogRepository()),
        const SearchScreen(initialQuery: 'zzz'),
      ),
    );
    await settle(tester);

    expect(tester.takeException(), isNull);
    expect(find.text('No results for “zzz”'), findsOneWidget);
  });
}
