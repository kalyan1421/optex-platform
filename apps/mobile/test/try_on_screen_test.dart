import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:optex_mobile/core/models/money.dart';
import 'package:optex_mobile/features/catalog/domain/product.dart';
import 'package:optex_mobile/features/catalog/state/catalog_providers.dart';
import 'package:optex_mobile/features/commerce/state/cart_providers.dart';
import 'package:optex_mobile/features/try_on/domain/try_on_asset.dart';
import 'package:optex_mobile/features/try_on/state/try_on_providers.dart';
import 'package:optex_mobile/features/try_on/try_on_strings.dart';
import 'package:optex_mobile/features/try_on/ui/try_on_screen.dart';
import 'package:optex_mobile/features/try_on/ui/widgets/frame_carousel.dart';

final TryOnManifest _manifest = TryOnManifest.parse('''
{
  "kilimani-round": {"mode": "cutout", "src": "/products/kilimani-round/tryon.webp",
    "width": 800, "height": 222, "eyeLine": 0.414,
    "crop": {"x": 0.08, "y": 0.38, "w": 0.83, "h": 0.23}},
  "westlands-square": {"mode": "multiply", "src": "/products/westlands-square/front.webp",
    "width": 800, "height": 300, "eyeLine": 0.5,
    "crop": {"x": 0.1, "y": 0.2, "w": 0.8, "h": 0.4}}
}''');

Product _product(String slug, String name) =>
    Product.fromJson(<String, dynamic>{
      'id': 'id-$slug',
      'sku': 'SKU-$slug',
      'slug': slug,
      'name': name,
      'price_kes': 3500,
    });

Widget _app({AsyncValue<TryOnManifest>? manifest, bool productFails = false}) {
  final GoRouter router = GoRouter(
    initialLocation: '/try-on',
    routes: <RouteBase>[
      GoRoute(
        path: '/shop',
        builder: (_, _) => const Scaffold(body: Text('Shop page')),
      ),
      GoRoute(
        path: '/try-on',
        builder: (_, _) => const TryOnScreen(initialSlug: 'kilimani-round'),
      ),
      GoRoute(
        path: '/product/:slug',
        builder: (_, GoRouterState s) =>
            Scaffold(body: Text('Product ${s.pathParameters['slug']}')),
      ),
      GoRoute(
        path: '/cart',
        builder: (_, _) => const Scaffold(body: Text('Bag page')),
      ),
    ],
  );
  return ProviderScope(
    overrides: [
      tryOnManifestProvider.overrideWithValue(
        manifest ?? AsyncData<TryOnManifest>(_manifest),
      ),
      cartItemCountProvider.overrideWithValue(2),
      productBySlugProvider.overrideWith((Ref ref, String slug) async {
        if (productFails) throw StateError('offline');
        return _product(
          slug,
          slug == 'kilimani-round' ? 'Kilimani Round' : 'Westlands Square',
        );
      }),
    ],
    child: MaterialApp.router(
      routerConfig: router,
      builder: (BuildContext context, Widget? child) => MediaQuery(
        data: MediaQuery.of(context).copyWith(disableAnimations: true),
        child: child!,
      ),
    ),
  );
}

void _phoneSize(WidgetTester tester) {
  tester.view.physicalSize = const Size(375, 812);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

void main() {
  testWidgets('intro shows the frames, name, price and both actions', (
    WidgetTester tester,
  ) async {
    _phoneSize(tester);
    await tester.pumpWidget(_app());
    await tester.pumpAndSettle();

    expect(find.text(TryOnStrings.title), findsOneWidget);
    expect(find.text(TryOnStrings.introTitle), findsOneWidget);
    expect(find.text(TryOnStrings.useCamera).hitTestable(), findsOneWidget);
    expect(find.text(TryOnStrings.usePhoto), findsOneWidget);
    expect(find.byType(FrameCarousel), findsOneWidget);
    expect(find.text('Kilimani Round'), findsOneWidget);
    expect(find.text(formatKes(3500)), findsOneWidget);
    expect(find.text(TryOnStrings.seeDetails), findsOneWidget);
    expect(find.text(TryOnStrings.chooseFrame), findsOneWidget);
    expect(find.byTooltip('Bag, 2 items'), findsOneWidget);
    // The size slider only appears once a face can be shown.
    expect(find.byType(Slider), findsNothing);
    // So is the fit disclaimer: the intro already covers privacy.
    expect(find.text(TryOnStrings.disclaimer), findsNothing);
    expect(tester.takeException(), isNull);
  });

  // The frames used to sit under the picture sideways too, over the button
  // that starts the camera.
  for (final Size phone in const <Size>[Size(915, 412), Size(640, 360)]) {
    testWidgets('every button can be reached sideways at $phone', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = phone;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(_app());
      await tester.pumpAndSettle();

      for (final String label in <String>[
        TryOnStrings.useCamera,
        TryOnStrings.usePhoto,
        TryOnStrings.seeDetails,
        TryOnStrings.chooseFrame,
      ]) {
        expect(find.text(label).hitTestable(), findsOneWidget, reason: label);
      }
      expect(find.text('Kilimani Round'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('picking another frame updates the name under the carousel', (
    WidgetTester tester,
  ) async {
    _phoneSize(tester);
    await tester.pumpWidget(_app());
    await tester.pumpAndSettle();

    await tester.tap(find.bySemanticsLabel('Frame 2 of 2'));
    await tester.pumpAndSettle();

    expect(find.text('Westlands Square'), findsOneWidget);
    expect(find.text('Kilimani Round'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Choose this frame opens the product page', (
    WidgetTester tester,
  ) async {
    _phoneSize(tester);
    await tester.pumpWidget(_app());
    await tester.pumpAndSettle();

    await tester.tap(find.text(TryOnStrings.chooseFrame));
    await tester.pumpAndSettle();
    expect(find.text('Product kilimani-round'), findsOneWidget);
  });

  testWidgets('back with nothing underneath goes to the shop', (
    WidgetTester tester,
  ) async {
    _phoneSize(tester);
    await tester.pumpWidget(_app());
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip(TryOnStrings.back));
    await tester.pumpAndSettle();
    expect(find.text('Shop page'), findsOneWidget);
  });

  testWidgets('loading shows the face guide, not a spinner', (
    WidgetTester tester,
  ) async {
    _phoneSize(tester);
    await tester.pumpWidget(
      _app(manifest: const AsyncLoading<TryOnManifest>()),
    );
    await tester.pump();

    expect(find.text(TryOnStrings.loadingFrames), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsNothing);
    expect(find.byType(FrameCarousel), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('no frames shows an empty state with a way to the shop', (
    WidgetTester tester,
  ) async {
    _phoneSize(tester);
    await tester.pumpWidget(
      _app(manifest: const AsyncData<TryOnManifest>(TryOnManifest.empty)),
    );
    await tester.pumpAndSettle();

    expect(find.text(TryOnStrings.noFrames), findsOneWidget);
    await tester.tap(find.text(TryOnStrings.browseShop));
    await tester.pumpAndSettle();
    expect(find.text('Shop page'), findsOneWidget);
  });

  testWidgets('a product that will not load says so and holds the order', (
    WidgetTester tester,
  ) async {
    _phoneSize(tester);
    await tester.pumpWidget(_app(productFails: true));
    await tester.pumpAndSettle();

    expect(find.text(TryOnStrings.productUnavailable), findsOneWidget);
    final FilledButton choose = tester.widget<FilledButton>(
      find.widgetWithText(FilledButton, TryOnStrings.chooseFrame),
    );
    expect(choose.onPressed, isNull);
    expect(tester.takeException(), isNull);
  });

  testWidgets('camera refused offers settings, a photo and a retry', (
    WidgetTester tester,
  ) async {
    _phoneSize(tester);
    final TestDefaultBinaryMessenger messenger =
        tester.binding.defaultBinaryMessenger;
    const MethodChannel camera = MethodChannel('plugins.flutter.io/camera');
    const MethodChannel permissions = MethodChannel(
      'flutter.baseflow.com/permissions/methods',
    );
    final List<String> calls = <String>[];
    messenger.setMockMethodCallHandler(camera, (MethodCall call) async {
      throw PlatformException(code: 'CameraAccessDenied');
    });
    messenger.setMockMethodCallHandler(permissions, (MethodCall call) async {
      calls.add(call.method);
      return true;
    });
    addTearDown(() {
      messenger.setMockMethodCallHandler(camera, null);
      messenger.setMockMethodCallHandler(permissions, null);
    });

    await tester.pumpWidget(_app());
    await tester.pumpAndSettle();
    await tester.tap(find.text(TryOnStrings.useCamera));
    await tester.pumpAndSettle();

    expect(find.text(TryOnStrings.cameraDeniedTitle), findsOneWidget);
    expect(find.text(TryOnStrings.pickPhoto), findsOneWidget);
    expect(find.text(TryOnStrings.tryCameraAgain), findsOneWidget);
    expect(tester.takeException(), isNull);

    await tester.tap(find.text(TryOnStrings.openSettings));
    await tester.pumpAndSettle();
    expect(calls, contains('openAppSettings'));
  });
}
