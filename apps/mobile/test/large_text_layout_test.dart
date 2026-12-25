import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/auth/auth_models.dart';
import 'package:optex_mobile/core/models/paginated.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/account/data/wishlist_repository.dart';
import 'package:optex_mobile/features/account/domain/wishlist_item.dart';
import 'package:optex_mobile/features/account/state/wishlist_providers.dart';
import 'package:optex_mobile/features/account/ui/login_screen.dart';
import 'package:optex_mobile/features/account/ui/signup_screen.dart';
import 'package:optex_mobile/features/account/ui/wishlist_screen.dart';
import 'package:optex_mobile/features/catalog/domain/lens_option.dart';
import 'package:optex_mobile/features/catalog/state/add_to_cart.dart';
import 'package:optex_mobile/features/catalog/ui/lens_flow/lens_flow_widgets.dart';
import 'package:optex_mobile/features/catalog/ui/shop_screen.dart';
import 'package:optex_mobile/features/catalog/ui/widgets/product_card.dart';
import 'package:optex_mobile/features/clinical/ui/widgets/measurement_table.dart';
import 'package:optex_mobile/features/clinical/ui/widgets/slot_pickers.dart';
import 'package:optex_mobile/features/commerce/state/cart_providers.dart';
import 'package:optex_mobile/features/orders/data/orders_repository.dart';
import 'package:optex_mobile/features/orders/domain/order.dart';
import 'package:optex_mobile/features/orders/state/orders_providers.dart';
import 'package:optex_mobile/features/orders/ui/orders_screen.dart';
import 'package:optex_mobile/features/ui_kit/ui_kit.dart';

import 'support/android_text.dart';
import 'support/catalog_fakes.dart';

/// Every screen here must stay whole at Android's 150% text size, on a small
/// phone (320), a common one (360) and a large one (407). See
/// `support/android_text.dart` for why the framework's own scaler is no use.
class _SignedOut extends AuthController {
  @override
  AuthState build() =>
      const AuthState(status: AuthStatus.unauthenticated, user: null);
}

class _SignedIn extends AuthController {
  @override
  AuthState build() => const AuthState(
    status: AuthStatus.authenticated,
    user: AuthUser(id: 'u1'),
  );
}

class _Wishlist extends Fake implements WishlistRepository {
  @override
  Future<List<WishlistItem>> list() async => <WishlistItem>[
    for (final String id in <String>['a', 'b', 'c'])
      WishlistItem.fromJson(<String, dynamic>{
        'productId': id,
        'addedAt': '2026-12-01T00:00:00Z',
        'product': <String, dynamic>{
          'id': id,
          'slug': 'frame-$id',
          'name': 'Nairobi Classic Rectangle Frame in Matte Black Acetate',
          'brand': 'Optex',
          'priceKes': 24000,
          'isActive': true,
        },
      }),
  ];
}

class _Orders extends Fake implements OrdersRepository {
  @override
  Future<Paginated<OrderSummary>> list({
    int page = 1,
    int pageSize = 20,
  }) async {
    final OrderSummary order = OrderSummary.fromJson(<String, dynamic>{
      'id': 'o1',
      'orderNumber': 'OPX-2026-000001',
      'status': 'dispatched',
      'paymentStatus': 'pending',
      'paymentMethod': 'cod',
      'totalKes': 124500,
      'discountKes': 0,
      'itemCount': 2,
      'createdAt': '2026-12-24T16:00:00Z',
      'refundedKes': 0,
      'lines': <dynamic>[
        <String, dynamic>{'name': 'Classic Aviator', 'quantity': 2},
      ],
    });
    return Paginated<OrderSummary>(
      items: <OrderSummary>[order],
      total: 1,
      page: 1,
      pageSize: 20,
    );
  }
}

Widget _app(Widget home, [List<dynamic> overrides = const <dynamic>[]]) =>
    ProviderScope(
      overrides: overrides.cast(),
      child: MaterialApp(
        theme: AppTheme.light,
        builder: largeTextBuilder,
        home: home,
      ),
    );

Widget _card(Widget child) => _app(
  Scaffold(
    body: Padding(padding: const EdgeInsets.all(32), child: child),
  ),
);

void main() {
  setUpAll(loadPhoneFont);

  test('the scaler grows small text and leaves a box height alone', () {
    const AndroidLargeText scaler = AndroidLargeText();
    expect(scaler.scale(14), 22);
    expect(scaler.scale(116), 116);
  });

  for (final double width in <double>[320, 360, 407]) {
    group('$width wide', () {
      Future<void> show(WidgetTester tester, Widget app) async {
        largeTextPhone(tester, width);
        await tester.pumpWidget(app);
        await settle(tester);
        expect(tester.takeException(), isNull);
      }

      testWidgets('login and sign-up', (WidgetTester tester) async {
        final List<dynamic> guest = <dynamic>[
          authControllerProvider.overrideWith(_SignedOut.new),
        ];
        await show(tester, _app(const LoginScreen(), guest));
        expectWhole(tester, find.byType(FilledButton));
        await show(tester, _app(const SignupScreen(), guest));
        expectWhole(tester, find.byType(FilledButton));
      });

      testWidgets('product cards show their price', (
        WidgetTester tester,
      ) async {
        await show(
          tester,
          _app(const ShopScreen(), catalogOverrides(FakeCatalogRepository())),
        );
        expect(find.byType(ProductCard), findsWidgets);
        expectWhole(tester, find.textContaining('KSh'));
      });

      testWidgets('wishlist tiles show price and button', (
        WidgetTester tester,
      ) async {
        await show(
          tester,
          _app(const WishlistScreen(), <dynamic>[
            wishlistRepositoryProvider.overrideWithValue(_Wishlist()),
            authControllerProvider.overrideWith(_SignedIn.new),
            cartItemCountProvider.overrideWithValue(2),
            addToCartHandlerProvider.overrideWithValue(
              (AddToCartIntent _) async {},
            ),
          ]),
        );
        expectWhole(tester, find.textContaining('KSh'));
        expectWhole(tester, find.text('Move to bag'));
      });

      testWidgets('an order keeps its whole number and total', (
        WidgetTester tester,
      ) async {
        await show(
          tester,
          _app(const OrdersScreen(), <dynamic>[
            ordersRepositoryProvider.overrideWithValue(_Orders()),
            wishlistIdsProvider.overrideWithValue(const <String>{}),
            cartItemCountProvider.overrideWithValue(0),
          ]),
        );
        expectWhole(tester, find.textContaining('OPX-2026-000001'));
        expectWhole(tester, find.textContaining('KSh 124,500'));
      });

      testWidgets('prescription figures never touch', (
        WidgetTester tester,
      ) async {
        void apart(List<String> figures) {
          final List<Rect> boxes = <Rect>[
            for (final String f in figures) tester.getRect(find.text(f)),
          ];
          for (int i = 0; i < boxes.length; i++) {
            expectWhole(tester, find.text(figures[i]));
            for (int j = i + 1; j < boxes.length; j++) {
              expect(
                boxes[i].inflate(1).overlaps(boxes[j].inflate(1)),
                isFalse,
                reason: '${figures[i]} touches ${figures[j]}',
              );
            }
          }
        }

        await show(
          tester,
          _card(
            const MeasurementTable(
              columns: <String>['SPH', 'CYL', 'AXIS', 'ADD', 'PD'],
              rightEye: <String>['-11.25', '-2.50', '175', '+1.25', '31.5'],
              leftEye: <String>['-10.75', '-3.75', '165', '+1.50', '32.5'],
            ),
          ),
        );
        apart(<String>['-11.25', '-2.50', '175', '+1.25', '31.5']);
        apart(<String>['-10.75', '-3.75', '165', '+1.50', '32.5']);

        await show(
          tester,
          _card(
            PowerTable(
              prescription: SavedPrescriptionRef(
                id: 'p1',
                createdAt: DateTime.utc(2026, 12, 24),
                right: const EyePower(
                  sphere: -11.25,
                  cylinder: -2.5,
                  axis: 175,
                  add: 1.25,
                  pd: 31.5,
                ),
                left: const EyePower(
                  sphere: -10.75,
                  cylinder: -3.75,
                  axis: 165,
                  add: 1.5,
                  pd: 32.5,
                ),
              ),
            ),
          ),
        );
        apart(<String>['−11.25', '−2.50', '175°', '+1.25', '31.5']);
      });

      testWidgets('booking days', (WidgetTester tester) async {
        await show(
          tester,
          _card(DateStrip(selected: null, onSelected: (String _) {})),
        );
        expectWhole(tester, find.byType(DateStrip));
      });

      testWidgets("a sheet's buttons clear the phone's navigation bar", (
        WidgetTester tester,
      ) async {
        // Three-button navigation: 48 points along the bottom.
        tester.view.padding = const FakeViewPadding(bottom: 48 * 3);
        tester.view.viewPadding = const FakeViewPadding(bottom: 48 * 3);
        await show(
          tester,
          _app(
            Builder(
              builder: (BuildContext context) => TextButton(
                onPressed: () => showChoiceSheet(
                  context,
                  title: 'Leave without your lenses?',
                  message: "You'll lose the choices you've made so far.",
                  secondaryLabel: 'Keep choosing',
                  primaryLabel: 'Leave',
                ),
                child: const Text('open'),
              ),
            ),
          ),
        );
        await tester.tap(find.text('open'));
        await settle(tester);
        expect(tester.takeException(), isNull);
        for (final Finder button in <Finder>[
          find.widgetWithText(FilledButton, 'Leave'),
          find.widgetWithText(OutlinedButton, 'Keep choosing'),
        ]) {
          expect(tester.getRect(button).bottom, lessThanOrEqualTo(900 - 48));
          expectWhole(tester, button);
        }
        // On one line each: a squeezed button wraps its label.
        expect(tester.getSize(find.text('Keep choosing')).height, lessThan(40));
      });
    });
  }
}
