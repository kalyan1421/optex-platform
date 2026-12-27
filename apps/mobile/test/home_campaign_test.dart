import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/router/routes.dart';
import 'package:optex_mobile/features/catalog/catalog_strings.dart';
import 'package:optex_mobile/features/catalog/domain/category.dart';
import 'package:optex_mobile/features/catalog/domain/delivery_info.dart';
import 'package:optex_mobile/features/catalog/domain/product.dart';
import 'package:optex_mobile/features/catalog/domain/promo_banner.dart';
import 'package:optex_mobile/features/catalog/ui/widgets/banner_carousel.dart';
import 'package:optex_mobile/features/catalog/ui/widgets/home_campaign.dart';

import 'support/catalog_fakes.dart';

/// The Lenskart-style home campaign: drawn banners, the promo strip and
/// "Shop by shape" say only what the shop's own data supports.
void main() {
  const Category eyeglasses = Category(
    id: 'c1',
    slug: 'eyeglasses',
    name: 'Eyeglasses',
    sortOrder: 1,
  );
  const Category kids = Category(
    id: 'c3',
    slug: 'kids',
    name: 'Kids',
    sortOrder: 3,
  );

  String cut(String id) => 'https://img.test/$id/tryon.webp';

  DeliveryInfo delivery({
    num? flat = 300,
    num? freeOver = 5000,
    bool pickup = true,
    bool zones = false,
  }) => DeliveryInfo.fromJson(<String, dynamic>{
    'flatFeeKes': flat,
    'freeOverKes': freeOver,
    'pickupInStore': pickup,
    'zones': zones ? <Object>[<String, Object>{}] : <Object>[],
  });

  group('drawn banners', () {
    test('no products: no frames banner, but try-on and eye test', () {
      final List<StorySlide> s = builtInStories(
        products: const <Product>[],
        total: 0,
        categories: const <Category>[],
      );
      expect(s.map((StorySlide x) => x.location), <String>[
        Routes.tryOn,
        Routes.appointmentBooking,
      ]);
    });

    test('"from" price only when the sample holds the whole range', () {
      final List<Product> p = <Product>[
        fakeProduct('1', price: 4200),
        fakeProduct('2', price: 3500),
        fakeProduct('3', price: 9000),
      ];
      final StorySlide whole = builtInStories(
        products: p,
        total: 3,
        categories: const <Category>[],
      ).first;
      expect(whole.body, '3 styles, from KSh 3,500');

      final StorySlide part = builtInStories(
        products: p,
        total: 40,
        categories: const <Category>[],
      ).first;
      expect(part.body, '40 styles');
    });

    test('frames banner shows different shapes, not one shape thrice', () {
      final List<StorySlide> s = builtInStories(
        products: <Product>[
          fakeProduct('1', shape: 'Round', cutout: cut('1')),
          fakeProduct('2', shape: 'Round', cutout: cut('2')),
          fakeProduct('3', shape: 'Square', cutout: cut('3')),
          fakeProduct('4', shape: 'Round'),
        ],
        total: 4,
        categories: const <Category>[],
      );
      expect(s.first.cutouts, <String>[cut('1'), cut('3')]);
    });

    test('kids banner only with a kids category and a kids cut-out', () {
      bool hasKids(List<Product> p, List<Category> c) => builtInStories(
        products: p,
        total: p.length,
        categories: c,
      ).any((StorySlide x) => x.kicker == CatalogStrings.storyKidsKicker);

      final Product kidsFrame = fakeProduct(
        'k',
        categoryId: 'c3',
        cutout: cut('k'),
      );
      expect(hasKids(<Product>[kidsFrame], <Category>[kids]), isTrue);
      expect(hasKids(<Product>[kidsFrame], <Category>[eyeglasses]), isFalse);
      expect(
        hasKids(
          <Product>[fakeProduct('k', categoryId: 'c3')],
          <Category>[kids],
        ),
        isFalse,
      );
    });
  });

  group('promo strip', () {
    test('delivery figures only under one flat rule', () {
      List<String> titles(DeliveryInfo? d) =>
          promoItems(d).map((PromoItem i) => i.title).toList();

      expect(titles(delivery()).first, 'Free delivery over KSh 5,000');
      expect(titles(delivery(freeOver: null)).first, 'Delivery for KSh 300');
      expect(
        titles(delivery(zones: true)),
        isNot(contains(startsWith('Free delivery'))),
      );
      expect(
        titles(delivery(pickup: false)),
        isNot(contains(CatalogStrings.promoPickupTitle)),
      );
      expect(titles(null), <String>[CatalogStrings.promoPowerTitle]);
      expect(titles(delivery()), <String>[
        'Free delivery over KSh 5,000',
        CatalogStrings.promoPickupTitle,
        CatalogStrings.promoPowerTitle,
      ]);
    });
  });

  group('shop by shape', () {
    test('only photographed shapes, most stocked first', () {
      final List<ShapeEntry> e = shapeEntries(<Product>[
        fakeProduct('1', shape: 'Round', cutout: cut('1')),
        fakeProduct('2', shape: 'Square'),
        fakeProduct('3', shape: 'Square', cutout: cut('3')),
        fakeProduct('4', shape: 'Square'),
        fakeProduct('5', shape: 'Aviator'),
      ]);
      expect(e.map((ShapeEntry x) => '${x.shape}:${x.count}'), <String>[
        'Square:3',
        'Round:1',
      ]);
      expect(e.first.cutout, cut('3'));
    });
  });

  testWidgets('uploaded banners take the slot from the drawn ones', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    final FakeCatalogRepository repo = FakeCatalogRepository(
      banners: <PromoBanner>[
        PromoBanner.fromJson(<String, dynamic>{
          'id': 'b1',
          'image_url': 'https://img.test/banner.jpg',
          'headline': 'Mid-year frames event',
          'sort_order': 1,
        }),
      ],
    );
    await tester.pumpWidget(
      ProviderScope(
        overrides: catalogOverrides(repo).cast(),
        child: const MaterialApp(home: Scaffold(body: HomeHero())),
      ),
    );
    await settle(tester);

    expect(tester.takeException(), isNull);
    expect(find.text('Mid-year frames event'), findsOneWidget);
    expect(find.text(CatalogStrings.storyTryOnTitle), findsNothing);
  });

  testWidgets('with no uploads the drawn banners fill the slot', (
    WidgetTester tester,
  ) async {
    usePhoneSize(tester);
    await tester.pumpWidget(
      ProviderScope(
        overrides: catalogOverrides(FakeCatalogRepository()).cast(),
        child: const MaterialApp(home: Scaffold(body: HomeHero())),
      ),
    );
    await settle(tester);

    expect(tester.takeException(), isNull);
    expect(find.text(CatalogStrings.storyFramesTitle), findsOneWidget);
    expect(find.text(CatalogStrings.storyFramesCta), findsOneWidget);
  });

  group('drawn banner pages', () {
    final List<StorySlide> slides = builtInStories(
      products: <Product>[
        fakeProduct('1', shape: 'Round', cutout: cut('1')),
        fakeProduct('2', shape: 'Square', cutout: cut('2')),
        fakeProduct('k', categoryId: 'c3', shape: 'Oval', cutout: cut('k')),
      ],
      total: 3,
      categories: const <Category>[kids],
    );

    test('the try-on banner opens on another frame than the first banner', () {
      expect(slides[0].cutouts.first, isNot(slides[1].cutouts.first));
      expect(slides[1].cutouts, unorderedEquals(slides[0].cutouts));
    });

    for (final (String name, Size size, double text)
        in <(String, Size, double)>[
          ('small phone', const Size(320, 568), 1),
          ('small phone, very large text', const Size(320, 568), 3),
          ('tablet', const Size(1024, 1366), 1),
        ]) {
      testWidgets('every page fits: $name', (WidgetTester tester) async {
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = size;
        addTearDown(tester.view.reset);
        for (final StorySlide slide in slides) {
          await tester.pumpWidget(
            MaterialApp(
              home: MediaQuery(
                data: MediaQueryData(
                  size: size,
                  textScaler: TextScaler.linear(text),
                ),
                child: Scaffold(
                  body: HeroCarousel(
                    key: ValueKey<String>(slide.title),
                    slides: <HeroSlide>[slide],
                  ),
                ),
              ),
            ),
          );
          await tester.pump(const Duration(seconds: 2));
          expect(tester.takeException(), isNull, reason: slide.title);
          expect(find.text(slide.cta), findsOneWidget);
        }
      });
    }

    testWidgets('frames take turns, and stay put with reduced motion', (
      WidgetTester tester,
    ) async {
      usePhoneSize(tester);
      Future<List<double>> shown({required bool still}) async {
        await tester.pumpWidget(
          MaterialApp(
            home: Builder(
              builder: (BuildContext context) => MediaQuery(
                data: MediaQuery.of(context).copyWith(disableAnimations: still),
                child: Scaffold(
                  body: HeroCarousel(slides: <HeroSlide>[slides.first]),
                ),
              ),
            ),
          ),
        );
        await tester.pump(const Duration(seconds: 2));
        return tester
            .widgetList<AnimatedOpacity>(find.byType(AnimatedOpacity))
            .map((AnimatedOpacity o) => o.opacity)
            .toList();
      }

      expect(await shown(still: false), <double>[0, 1, 0]);
      expect(await shown(still: true), <double>[1, 0, 0]);
    });
  });
}
