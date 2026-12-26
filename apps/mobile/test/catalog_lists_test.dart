import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/catalog/catalog_links.dart';
import 'package:optex_mobile/features/catalog/domain/category.dart';
import 'package:optex_mobile/features/catalog/domain/product_filters.dart';
import 'package:optex_mobile/features/catalog/ui/category_screen.dart';
import 'package:optex_mobile/features/catalog/ui/shop_screen.dart';
import 'package:optex_mobile/features/catalog/ui/widgets/filter_sheet.dart';
import 'package:optex_mobile/features/catalog/ui/widgets/product_card.dart';

import 'support/catalog_fakes.dart';

/// The product lists (shop and category): presets carried by links, the
/// Sort · Filter · View bar, grid and list cards, and the filter page — all
/// at a 375-point phone width, where a long name or a badge would overflow
/// first.
void main() {
  group('ListPreset', () {
    test('a link with no preset keeps the list as it was', () {
      expect(ListPreset.fromQuery(<String, String>{}), isNull);
      expect(ListPreset.fromQuery(<String, String>{'q': 'x'}), isNull);
    });

    test('round-trips a shop link', () {
      final String link = shopLocation(
        categorySlug: 'sunglasses',
        gender: 'Women',
        shape: 'Cat-eye',
        sort: ProductSortOption.priceAsc,
      );
      final Uri uri = Uri.parse(link);
      expect(uri.path, '/shop');
      final ListPreset preset = ListPreset.fromQuery(uri.queryParameters)!;
      final ProductFilters f = preset.toFilters();
      expect(f.categorySlug, 'sunglasses');
      expect(f.gender, 'Women');
      expect(f.shape, 'Cat-eye');
      expect(f.sort, ProductSortOption.priceAsc);
    });

    test('"See everything" clears filters but keeps the category', () {
      final Uri uri = Uri.parse(
        categoryLocation('eyeglasses', everything: true),
      );
      final ListPreset preset = ListPreset.fromQuery(uri.queryParameters)!;
      final ProductFilters f = preset.toFilters(
        lockedCategorySlug: 'eyeglasses',
      );
      expect(f, const ProductFilters(categorySlug: 'eyeglasses'));
    });

    test('a category screen cannot be moved off its category by a link', () {
      final ListPreset preset = ListPreset.fromQuery(<String, String>{
        'category': 'other',
        'shape': 'Round',
      })!;
      expect(
        preset.toFilters(lockedCategorySlug: 'eyeglasses').categorySlug,
        'eyeglasses',
      );
    });

    test('an unknown sort falls back to newest', () {
      final ListPreset preset = ListPreset.fromQuery(<String, String>{
        'sort': 'cheapest',
      })!;
      expect(preset.toFilters().sort, ProductSortOption.newest);
    });

    test('two "See everything" links are two addresses', () {
      // The shop may still be open behind the bag, filtered since.
      expect(
        shopLocation(everything: true),
        isNot(shopLocation(everything: true)),
      );
    });

    test('a plain shop link carries no query at all', () {
      expect(shopLocation(), '/shop');
    });
  });

  group('Shop list', () {
    testWidgets('grid fits a 375pt phone and shows the action bar', (
      WidgetTester tester,
    ) async {
      usePhoneSize(tester);
      final FakeCatalogRepository repo = FakeCatalogRepository();
      await tester.pumpWidget(
        catalogApp(
          catalogOverrides(repo, tryOnSlugs: <String>{'frame-1'}),
          const ShopScreen(),
        ),
      );
      await settle(tester);

      expect(tester.takeException(), isNull);
      expect(find.byType(ProductCard), findsWidgets);
      expect(find.text('8 results'), findsOneWidget);
      expect(find.text('Sort'), findsOneWidget);
      expect(find.text('Filter'), findsOneWidget);
      expect(find.text('View'), findsOneWidget);
      // Only the frame in the try-on manifest offers it.
      expect(find.text('Try on'), findsOneWidget);
    });

    testWidgets('View switches to full-width list cards', (
      WidgetTester tester,
    ) async {
      usePhoneSize(tester);
      await tester.pumpWidget(
        catalogApp(
          catalogOverrides(FakeCatalogRepository()),
          const ShopScreen(),
        ),
      );
      await settle(tester);

      await tester.tap(find.text('View'));
      await settle(tester);
      await tester.tap(find.text('List'));
      await settle(tester);

      expect(tester.takeException(), isNull);
      expect(find.byType(ProductListCard), findsWidgets);
      expect(find.byType(ProductCard), findsNothing);
    });

    testWidgets('Sort re-queries the server with the chosen order', (
      WidgetTester tester,
    ) async {
      usePhoneSize(tester);
      final FakeCatalogRepository repo = FakeCatalogRepository();
      await tester.pumpWidget(
        catalogApp(catalogOverrides(repo), const ShopScreen()),
      );
      await settle(tester);

      await tester.tap(find.text('Sort'));
      await settle(tester);
      await tester.tap(find.text('Price: low to high'));
      await settle(tester);

      expect(repo.listCalls.last.sort, ProductSortOption.priceAsc);
    });

    testWidgets('a quick chip filters, and the Filter badge counts it', (
      WidgetTester tester,
    ) async {
      usePhoneSize(tester);
      final FakeCatalogRepository repo = FakeCatalogRepository();
      await tester.pumpWidget(
        catalogApp(catalogOverrides(repo), const ShopScreen()),
      );
      await settle(tester);

      await tester.tap(find.text('Women').first);
      await settle(tester);

      expect(repo.listCalls.last.gender, 'Women');
      expect(find.text('4 results'), findsOneWidget);
      expect(find.bySemanticsLabel('Filter, 1 applied'), findsOneWidget);
    });

    testWidgets('a preset link opens the list already filtered', (
      WidgetTester tester,
    ) async {
      usePhoneSize(tester);
      final FakeCatalogRepository repo = FakeCatalogRepository();
      await tester.pumpWidget(
        catalogApp(
          catalogOverrides(repo),
          const ShopScreen(preset: ListPreset(shape: 'Cat-eye')),
        ),
      );
      await settle(tester);

      expect(
        repo.listCalls.any((ProductFilters f) => f.shape == 'Cat-eye'),
        isTrue,
      );
      expect(find.text('4 results'), findsOneWidget);
    });

    testWidgets('a link followed while the shop is open is applied', (
      WidgetTester tester,
    ) async {
      usePhoneSize(tester);
      final FakeCatalogRepository repo = FakeCatalogRepository();
      final ValueNotifier<String> location = ValueNotifier<String>(
        shopLocation(shape: 'Round'),
      );
      addTearDown(location.dispose);
      await tester.pumpWidget(
        catalogApp(
          catalogOverrides(repo),
          ValueListenableBuilder<String>(
            valueListenable: location,
            builder: (_, String link, _) => ShopScreen(
              preset: ListPreset.fromQuery(Uri.parse(link).queryParameters),
            ),
          ),
        ),
      );
      await settle(tester);
      expect(repo.listCalls.last.shape, 'Round');

      location.value = shopLocation(everything: true);
      await settle(tester);
      expect(repo.listCalls.last.shape, isNull);
    });

    testWidgets('nothing matching shows the empty state with Clear filters', (
      WidgetTester tester,
    ) async {
      usePhoneSize(tester);
      await tester.pumpWidget(
        catalogApp(
          catalogOverrides(FakeCatalogRepository()),
          const ShopScreen(preset: ListPreset(shape: 'Aviator')),
        ),
      );
      await settle(tester);

      expect(tester.takeException(), isNull);
      expect(find.text('No frames match these filters'), findsOneWidget);
      expect(find.text('Clear filters'), findsOneWidget);
    });
  });

  group('Shop title', () {
    const List<Category> cats = <Category>[
      Category(id: 'c1', slug: 'sunglasses', name: 'Sunglasses', sortOrder: 1),
    ];

    test('names the one shape or category narrowing the list', () {
      expect(shopTitleFor(const ProductFilters(), cats), 'All frames');
      expect(
        shopTitleFor(const ProductFilters(shape: 'Wayfarer'), cats),
        'Wayfarer',
      );
      expect(
        shopTitleFor(const ProductFilters(categorySlug: 'sunglasses'), cats),
        'Sunglasses',
      );
      // Not loaded (or retired): the generic title, never a raw slug.
      expect(
        shopTitleFor(const ProductFilters(categorySlug: 'kids'), cats),
        'All frames',
      );
      // Two filters: no single name fits.
      expect(
        shopTitleFor(
          const ProductFilters(shape: 'Wayfarer', gender: 'women'),
          cats,
        ),
        'All frames',
      );
    });

    testWidgets('a shape link titles the list by its shape', (
      WidgetTester tester,
    ) async {
      usePhoneSize(tester);
      await tester.pumpWidget(
        catalogApp(
          catalogOverrides(FakeCatalogRepository()),
          ShopScreen(
            preset: ListPreset.fromQuery(<String, String>{'shape': 'Wayfarer'}),
          ),
        ),
      );
      await settle(tester);

      expect(tester.takeException(), isNull);
      expect(
        find.descendant(
          of: find.byType(AppBar),
          matching: find.text('Wayfarer'),
        ),
        findsOneWidget,
      );
    });
  });

  group('Category list', () {
    testWidgets('fits a phone and keeps its category off the filter count', (
      WidgetTester tester,
    ) async {
      usePhoneSize(tester);
      await tester.pumpWidget(
        catalogApp(
          catalogOverrides(FakeCatalogRepository()),
          const CategoryScreen(slug: 'eyeglasses'),
        ),
      );
      await settle(tester);

      expect(tester.takeException(), isNull);
      expect(find.text('Eyeglasses'), findsOneWidget);
      expect(find.bySemanticsLabel(RegExp('applied')), findsNothing);
    });
  });

  group('Filter page', () {
    testWidgets('two panes, shape cards, and a real result count', (
      WidgetTester tester,
    ) async {
      usePhoneSize(tester);
      ProductFilters? applied;
      await tester.pumpWidget(
        catalogApp(
          catalogOverrides(FakeCatalogRepository()),
          Builder(
            builder: (BuildContext context) => Scaffold(
              body: Center(
                child: TextButton(
                  onPressed: () async {
                    applied = await showProductFilters(
                      context,
                      initial: const ProductFilters(),
                    );
                  },
                  child: const Text('open'),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('open'));
      await settle(tester);

      expect(tester.takeException(), isNull);
      expect(find.text('Category'), findsWidgets);
      expect(find.text('Frame shape'), findsOneWidget);
      expect(find.text('Show 8 results'), findsOneWidget);

      await tester.tap(find.text('Frame shape'));
      await settle(tester);
      expect(tester.takeException(), isNull);
      await tester.tap(find.bySemanticsLabel('Cat-eye'));
      await settle(tester);
      expect(find.text('Show 4 results'), findsOneWidget);

      await tester.tap(find.text('Show 4 results'));
      await settle(tester);
      expect(applied?.shape, 'Cat-eye');
    });

    testWidgets('Clear all keeps a locked category', (
      WidgetTester tester,
    ) async {
      usePhoneSize(tester);
      ProductFilters? applied;
      await tester.pumpWidget(
        catalogApp(
          catalogOverrides(FakeCatalogRepository()),
          Builder(
            builder: (BuildContext context) => Scaffold(
              body: Center(
                child: TextButton(
                  onPressed: () async {
                    applied = await showProductFilters(
                      context,
                      initial: const ProductFilters(
                        categorySlug: 'eyeglasses',
                        shape: 'Round',
                      ),
                      lockedCategorySlug: 'eyeglasses',
                    );
                  },
                  child: const Text('open'),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('open'));
      await settle(tester);

      // The category is the screen, so it is not offered as a facet.
      expect(find.text('Category'), findsNothing);
      await tester.tap(find.text('Clear all'));
      await settle(tester);
      await tester.tap(find.textContaining('Show'));
      await settle(tester);
      expect(applied, const ProductFilters(categorySlug: 'eyeglasses'));
    });
  });
}
