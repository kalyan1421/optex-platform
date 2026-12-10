import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/catalog/data/recent_searches_store.dart';
import 'package:optex_mobile/features/catalog/state/recent_searches.dart';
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

  group('recent searches', () {
    testWidgets('stored terms show as chips that search again', (
      WidgetTester tester,
    ) async {
      usePhoneSize(tester);
      final FakeCatalogRepository repo = FakeCatalogRepository();
      final MemoryRecentSearchesStore store = MemoryRecentSearchesStore(
        <String>['aviator', 'Classic'],
      );
      await tester.pumpWidget(
        catalogApp(
          catalogOverrides(repo, recentSearches: store),
          const SearchScreen(),
        ),
      );
      await settle(tester);

      expect(find.text('Recent searches'), findsOneWidget);
      expect(find.byKey(const Key('recent-search-aviator')), findsOneWidget);

      await tester.tap(find.byKey(const Key('recent-search-Classic')));
      await settle(tester);
      expect(repo.searchCalls, <String>['Classic']);
      // Searching it again moves it to the front.
      expect(store.saved, <String>['Classic', 'aviator']);
    });

    testWidgets('a submitted term is remembered; Clear forgets them all', (
      WidgetTester tester,
    ) async {
      usePhoneSize(tester);
      final MemoryRecentSearchesStore store = MemoryRecentSearchesStore();
      await tester.pumpWidget(
        catalogApp(
          catalogOverrides(FakeCatalogRepository(), recentSearches: store),
          const SearchScreen(),
        ),
      );
      await settle(tester);
      expect(find.text('Recent searches'), findsNothing);

      await tester.enterText(find.byType(TextField), 'round');
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await settle(tester);
      expect(store.saved, <String>['round']);

      // Back to an empty box: the term is offered.
      await tester.tap(find.byTooltip('Clear search'));
      await settle(tester);
      expect(find.byKey(const Key('recent-search-round')), findsOneWidget);

      await tester.tap(find.byKey(const Key('recent-searches-clear')));
      await settle(tester);
      expect(find.text('Recent searches'), findsNothing);
      expect(store.saved, isEmpty);
    });

    testWidgets('a term still typed on leaving is remembered, without error', (
      WidgetTester tester,
    ) async {
      usePhoneSize(tester);
      final MemoryRecentSearchesStore store = MemoryRecentSearchesStore();
      await tester.pumpWidget(
        catalogApp(
          catalogOverrides(FakeCatalogRepository(), recentSearches: store),
          Builder(
            builder: (BuildContext context) => TextButton(
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const SearchScreen()),
              ),
              child: const Text('open search'),
            ),
          ),
        ),
      );
      await tester.tap(find.text('open search'));
      await settle(tester);

      // Typed and left to settle, never submitted.
      await tester.enterText(find.byType(TextField), 'round');
      await settle(tester);
      expect(store.saved, isEmpty);

      // Saving from dispose() threw "Tried to modify a provider while the
      // widget tree was building"; it now runs once the screen is gone.
      Navigator.of(tester.element(find.byType(SearchScreen))).pop();
      await settle(tester);
      expect(tester.takeException(), isNull);
      expect(store.saved, <String>['round']);
    });

    test('dedupes by letter case, skips one-letter terms, keeps 8', () async {
      final ProviderContainer c = ProviderContainer(
        overrides: [
          recentSearchesStoreProvider.overrideWithValue(
            MemoryRecentSearchesStore(),
          ),
        ],
      );
      addTearDown(c.dispose);
      final RecentSearches recent = c.read(recentSearchesProvider.notifier);
      await Future<void>.delayed(Duration.zero);

      recent.add('Round');
      recent.add('round');
      recent.add('r');
      expect(c.read(recentSearchesProvider), <String>['round']);

      for (int i = 0; i < 10; i++) {
        recent.add('term $i');
      }
      final List<String> kept = c.read(recentSearchesProvider);
      expect(kept, hasLength(kMaxRecentSearches));
      expect(kept.first, 'term 9');
    });
  });
}
