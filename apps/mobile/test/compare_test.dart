import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/catalog/domain/product.dart';
import 'package:optex_mobile/features/compare/data/compare_store.dart';
import 'package:optex_mobile/features/compare/domain/compare_item.dart';
import 'package:optex_mobile/features/compare/state/compare_providers.dart';
import 'package:optex_mobile/features/compare/ui/compare_screen.dart';

Product _product(
  String n, {
  String? description,
  int? stock = 10,
  String? name,
}) => Product.fromJson(<String, dynamic>{
  'id': 'id-$n',
  'sku': 'SKU-$n',
  'slug': 'frame-$n',
  'name': name ?? 'Frame $n',
  'brand': 'Brand $n',
  'frame_shape': 'Round',
  'frame_material': 'Acetate',
  'description': description,
  'price_kes': 4500 + int.parse(n),
  'images': <String>['/products/frame-$n/front.webp'],
  'available_stock': stock,
});

ProviderContainer _container(MemoryCompareStore store) {
  final ProviderContainer c = ProviderContainer(
    overrides: [compareStoreProvider.overrideWithValue(store)],
  );
  addTearDown(c.dispose);
  return c;
}

void main() {
  group('CompareController', () {
    test('adds up to three and refuses a fourth without evicting', () async {
      final MemoryCompareStore store = MemoryCompareStore();
      final ProviderContainer c = _container(store);
      final CompareController ctl = c.read(compareProvider.notifier);
      await ctl.ready();

      expect(ctl.toggle(_product('1')), CompareToggleResult.added);
      expect(ctl.toggle(_product('2')), CompareToggleResult.added);
      expect(ctl.toggle(_product('3')), CompareToggleResult.added);
      expect(ctl.toggle(_product('4')), CompareToggleResult.full);

      expect(c.read(compareProvider).map((CompareItem i) => i.id), <String>[
        'id-1',
        'id-2',
        'id-3',
      ]);
      expect(c.read(compareIdsProvider), contains('id-2'));
    });

    test('toggling a selected frame removes it', () async {
      final ProviderContainer c = _container(MemoryCompareStore());
      final CompareController ctl = c.read(compareProvider.notifier);
      await ctl.ready();

      ctl.toggle(_product('1'));
      expect(ctl.toggle(_product('1')), CompareToggleResult.removed);
      expect(c.read(compareProvider), isEmpty);
    });

    test('persists to the store and restores on the next launch', () async {
      final MemoryCompareStore store = MemoryCompareStore();
      final ProviderContainer first = _container(store);
      await first.read(compareProvider.notifier).ready();
      first.read(compareProvider.notifier)
        ..toggle(_product('1'))
        ..toggle(_product('2'));
      expect(store.saved, hasLength(2));

      final ProviderContainer second = _container(store);
      await second.read(compareProvider.notifier).ready();
      final List<CompareItem> restored = second.read(compareProvider);
      expect(restored.map((CompareItem i) => i.slug), <String>[
        'frame-1',
        'frame-2',
      ]);
      expect(restored.first.priceKes, 4501);
      expect(restored.first.brand, 'Brand 1');
    });

    test('clear empties the tray and the store', () async {
      final MemoryCompareStore store = MemoryCompareStore();
      final ProviderContainer c = _container(store);
      await c.read(compareProvider.notifier).ready();
      c.read(compareProvider.notifier)
        ..toggle(_product('1'))
        ..clear();
      expect(c.read(compareProvider), isEmpty);
      expect(store.saved, isEmpty);
    });

    test(
      'a change made before the stored tray loads is merged, not lost',
      () async {
        final MemoryCompareStore store = MemoryCompareStore(<CompareItem>[
          CompareItem.fromProduct(_product('1')),
        ]);
        final ProviderContainer c = _container(store);
        final CompareController ctl = c.read(compareProvider.notifier);
        ctl.toggle(_product('2')); // before ready()
        await ctl.ready();
        expect(
          c.read(compareProvider).map((CompareItem i) => i.id).toSet(),
          <String>{'id-1', 'id-2'},
        );
        expect(store.saved, hasLength(2));
      },
    );
  });

  group('CompareItem', () {
    test('round-trips through JSON', () {
      final CompareItem item = CompareItem.fromProduct(
        _product(
          '7',
          description: 'Round frame in acetate, black. Size 51□18-141.',
        ),
      );
      final CompareItem back = CompareItem.fromJson(item.toJson());
      expect(back.id, item.id);
      expect(back.size, item.size);
      expect(back.colour, item.colour);
      expect(back.availableStock, 10);
      expect(back.imageUrl, endsWith('/products/frame-7/front.webp'));
    });

    test('derives size from the box-glyph marking', () {
      expect(
        parseFrameSize('Square frame in titanium. Size 53□17-135.'),
        'Lens 53 · Bridge 17 · Temple 135 mm',
      );
      expect(
        parseFrameSize('Titan Eye+ DH 3195, adjustable nose pads. Size 52□18.'),
        'Lens 52 · Bridge 18 mm',
      );
      expect(
        parseFrameSize('Size: 52-17-140'),
        'Lens 52 · Bridge 17 · Temple 140 mm',
      );
    });

    test('does not mistake model numbers for a size', () {
      expect(parseFrameSize('William Moscot Eyewear 2511105, 63602.'), isNull);
      expect(parseFrameSize(null), isNull);
    });

    test('derives colour from the name, then the description', () {
      expect(parseColour('Eyeglasses — Black/Silver', null), 'Black/Silver');
      expect(
        parseColour('Eyeglasses', 'Rectangle frame in acetate, burgundy. X.'),
        'Burgundy',
      );
      expect(parseColour('Eyeglasses', 'A nice frame.'), isNull);
    });

    test('stock wording treats unknown as unknown, not out of stock', () {
      expect(
        CompareItem.fromProduct(_product('1', stock: null)).stockLabel,
        'Ask in store',
      );
      expect(
        CompareItem.fromProduct(_product('1', stock: 0)).stockLabel,
        'Out of stock',
      );
      expect(
        CompareItem.fromProduct(_product('1', stock: 3)).stockLabel,
        'Only 3 left',
      );
      expect(
        CompareItem.fromProduct(_product('1', stock: 30)).stockLabel,
        'In stock',
      );
    });
  });

  group('CompareScreen', () {
    testWidgets('shows the empty state with nothing selected', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            compareStoreProvider.overrideWithValue(MemoryCompareStore()),
          ],
          child: const MaterialApp(home: CompareScreen()),
        ),
      );
      await tester.pump();
      expect(find.text('Nothing to compare yet'), findsOneWidget);
    });

    testWidgets('renders a column per frame and removes one', (
      WidgetTester tester,
    ) async {
      final MemoryCompareStore store = MemoryCompareStore(<CompareItem>[
        CompareItem.fromProduct(
          _product(
            '1',
            description: 'Round frame in acetate, navy. Size 50□18-140.',
          ),
        ),
        CompareItem.fromProduct(_product('2', stock: 0)),
      ]);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [compareStoreProvider.overrideWithValue(store)],
          child: const MaterialApp(home: CompareScreen()),
        ),
      );
      await tester.pump();

      for (final String label in <String>[
        'Price',
        'Brand',
        'Shape',
        'Material',
        'Size',
        'Colour',
        'Stock',
      ]) {
        expect(find.text(label), findsOneWidget);
      }
      expect(find.text('Brand 1'), findsOneWidget);
      expect(find.text('Brand 2'), findsOneWidget);
      expect(find.text('Lens 50 · Bridge 18 · Temple 140 mm'), findsOneWidget);
      expect(find.text('Navy'), findsOneWidget);
      expect(find.text('Out of stock'), findsOneWidget);

      await tester.tap(find.byTooltip('Remove Frame 2'));
      await tester.pump();
      expect(find.text('Brand 2'), findsNothing);
      expect(store.saved, hasLength(1));
    });

    testWidgets('three frames fit a 375pt phone without overflow', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(375, 812);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final MemoryCompareStore store = MemoryCompareStore(<CompareItem>[
        for (final String n in <String>['1', '2', '3'])
          CompareItem.fromProduct(
            _product(n, name: 'A Rather Long Frame Name Number $n In Navy'),
          ),
      ]);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [compareStoreProvider.overrideWithValue(store)],
          child: const MaterialApp(home: CompareScreen()),
        ),
      );
      for (int i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(tester.takeException(), isNull);
      expect(find.text('Brand 3'), findsOneWidget);
    });
  });
}
