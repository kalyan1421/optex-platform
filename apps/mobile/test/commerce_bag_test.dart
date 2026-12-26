import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/auth/auth_models.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/account/data/wishlist_repository.dart';
import 'package:optex_mobile/features/account/domain/wishlist_item.dart';
import 'package:optex_mobile/features/account/state/wishlist_providers.dart';
import 'package:optex_mobile/features/commerce/data/cart_repository.dart';
import 'package:optex_mobile/features/commerce/domain/cart.dart';
import 'package:optex_mobile/features/commerce/domain/checkout_draft.dart';
import 'package:optex_mobile/features/commerce/domain/delivery_options.dart';
import 'package:optex_mobile/features/commerce/domain/lens_summary.dart';
import 'package:optex_mobile/features/commerce/domain/line_option.dart';
import 'package:optex_mobile/features/commerce/domain/payments_config.dart';
import 'package:optex_mobile/features/commerce/state/cart_providers.dart';
import 'package:optex_mobile/features/commerce/state/checkout_providers.dart';
import 'package:optex_mobile/features/commerce/state/payment_providers.dart';
import 'package:optex_mobile/features/commerce/ui/cart_screen.dart';

const LensSummary _lens = LensSummary(
  visionId: 'v-single',
  coatingIds: <String>['c-blue'],
  visionName: 'Single vision',
  visionPriceKes: 2000,
  coatings: <({String name, num priceKes})>[
    (name: 'Blue-light filter', priceKes: 1500),
  ],
  lensPriceKes: 3500,
  requiresPrescription: true,
  prescriptionOnFile: false,
  prescriptionLater: true,
);

const CartLine _withLens = CartLine(
  id: 'l1',
  productId: 'p1',
  quantity: 1,
  product: CartProduct(
    id: 'p1',
    slug: 'nairobi-round-acetate-tortoiseshell-with-a-long-name',
    name: 'Nairobi Round Acetate Frame in Tortoiseshell with a Long Name',
    brand: 'Optex Signature Collection',
  ),
  lineTotalKes: 7000,
  unitPriceKes: 7000,
  lens: _lens,
);

const CartLine _frameOnly = CartLine(
  id: 'l2',
  productId: 'p2',
  quantity: 2,
  product: CartProduct(
    id: 'p2',
    slug: 'mombasa-square',
    name: 'Mombasa Square',
  ),
  lineTotalKes: 7000,
  unitPriceKes: 3500,
);

Cart _cart(List<CartLine> lines, {num discount = 0, AppliedPromo? promo}) =>
    Cart(
      cartId: 'c1',
      lines: lines,
      itemCount: lines.fold<int>(0, (int n, CartLine l) => n + l.quantity),
      subtotalKes: 14000,
      discountKes: discount,
      vatKes: 2240,
      totalKes: 16240 - discount,
      promo: promo,
      delivery: const DeliveryQuote(
        deliveryFeeKes: 0,
        flatFeeKes: 300,
        freeOverKes: 5000,
        freeDelivery: true,
        remainingForFreeKes: 0,
        pickupInStore: true,
        nairobiSameDay: false,
      ),
    );

class _FakeCartRepo extends Fake implements CartRepository {
  _FakeCartRepo(this.cart);

  Cart cart;
  final List<String> removed = <String>[];
  final List<Map<String, Object?>> added = <Map<String, Object?>>[];

  @override
  Future<Cart> fetch() async => cart;

  @override
  Future<Cart> setQuantity(String lineId, int quantity) async =>
      throw ApiException(
        message: 'Cart item "$lineId" not found',
        statusCode: 404,
      );

  @override
  Future<Cart> removeLine(String lineId) async {
    removed.add(lineId);
    cart = _cart(cart.lines.where((CartLine l) => l.id != lineId).toList());
    return cart;
  }

  @override
  Future<Cart> addItem({
    required String productId,
    int quantity = 1,
    LineOption? option,
    Map<String, dynamic>? lens,
    required String requestId,
  }) async {
    added.add(<String, Object?>{
      'productId': productId,
      'quantity': quantity,
      'lens': lens,
    });
    cart = _cart(<CartLine>[_withLens, _frameOnly]);
    return cart;
  }

  @override
  Future<Cart> applyPromo(String code) async {
    cart = _cart(
      cart.lines,
      discount: 500,
      promo: AppliedPromo(
        code: code.toUpperCase(),
        discountType: 'fixed',
        value: 500,
        discountKes: 500,
      ),
    );
    return cart;
  }
}

class _FakeWishlistRepo extends Fake implements WishlistRepository {
  final List<String> saved = <String>[];

  @override
  Future<List<WishlistItem>> list() async => const <WishlistItem>[];

  @override
  Future<void> add(String productId) async => saved.add(productId);
}

class _Auth extends AuthController {
  @override
  AuthState build() => const AuthState(
    status: AuthStatus.authenticated,
    user: AuthUser(id: 'u1'),
  );
}

const SavedAddress _home = SavedAddress(
  id: 'home',
  isDefault: true,
  label: 'Home',
  shipping: ShippingAddress(
    name: 'Wanjiru Kamau',
    phone: '0712345678',
    address: '3 Ngong Rd',
    city: 'Nairobi',
    county: 'Nairobi',
  ),
);

Future<void> _pump(
  WidgetTester tester, {
  required _FakeCartRepo cart,
  _FakeWishlistRepo? wishlist,
  bool promoCodes = false,
  List<SavedAddress> saved = const <SavedAddress>[],
}) async {
  tester.view.physicalSize = const Size(375, 812);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        authControllerProvider.overrideWith(_Auth.new),
        cartRepositoryProvider.overrideWithValue(cart),
        wishlistRepositoryProvider.overrideWithValue(
          wishlist ?? _FakeWishlistRepo(),
        ),
        paymentsConfigProvider.overrideWith(
          (Ref ref) async => PaymentsConfig(
            mode: PaymentsConfig.fallback.mode,
            methods: PaymentsConfig.fallback.methods,
            promoCodes: promoCodes,
          ),
        ),
        deliveryOptionsProvider.overrideWith(
          (Ref ref) async => DeliveryOptions.none,
        ),
        savedAddressesProvider.overrideWith((Ref ref) async => saved),
        lastUsedAddressIdProvider.overrideWith((Ref ref) async => null),
      ],
      child: MaterialApp(
        theme: AppTheme.light,
        builder: (BuildContext context, Widget? child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(disableAnimations: true),
          child: child!,
        ),
        home: const CartScreen(),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('lays out a full bag at 375×812 without overflow', (
    WidgetTester tester,
  ) async {
    await _pump(
      tester,
      cart: _FakeCartRepo(_cart(<CartLine>[_withLens, _frameOnly])),
    );

    expect(tester.takeException(), isNull);
    expect(find.text('Your bag (3)'), findsOneWidget);
    expect(find.byKey(const Key('delivery-promise')), findsOneWidget);
    expect(find.text('Free delivery on this order'), findsOneWidget);
    expect(find.byKey(const Key('power-status-l1')), findsOneWidget);
    expect(find.text('Power: send later'), findsOneWidget);
    expect(find.byKey(const Key('power-status-l2')), findsNothing);
    expect(find.text('Frame only — add lenses'), findsOneWidget);
    // The sticky bar carries the server's bag total, never a recomputed one.
    expect(
      tester.widget<Text>(find.byKey(const Key('bag-total'))).data,
      contains('16,240'),
    );
    expect(find.byKey(const Key('bag-checkout')), findsOneWidget);
    expect(find.textContaining('your address'), findsOneWidget);
    // Promo codes are off at launch: no field.
    expect(find.text('Offers'), findsNothing);

    // The rest of the list, down to the bill, lays out too.
    await tester.drag(find.byType(ListView), const Offset(0, -2000));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('bag-bill')), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('the empty bag offers a way back to the frames', (
    WidgetTester tester,
  ) async {
    await _pump(tester, cart: _FakeCartRepo(_cart(const <CartLine>[])));
    expect(find.text('Your bag is empty'), findsOneWidget);
    expect(find.byKey(const Key('bag-browse-frames')), findsOneWidget);
    expect(find.byKey(const Key('bag-checkout')), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('remove, then undo puts the same line back', (
    WidgetTester tester,
  ) async {
    final _FakeCartRepo repo = _FakeCartRepo(
      _cart(<CartLine>[_withLens, _frameOnly]),
    );
    await _pump(tester, cart: repo);

    await tester.tap(find.byKey(const Key('remove-line-l1')));
    await tester.pumpAndSettle();
    expect(find.text('Remove from your bag?'), findsOneWidget);

    await tester.tap(find.byKey(const Key('remove-line-remove')));
    await tester.pumpAndSettle();
    expect(repo.removed, <String>['l1']);
    expect(find.byKey(const Key('bag-line-l1')), findsNothing);

    await tester.tap(find.byKey(const Key('bag-undo-remove')));
    await tester.pumpAndSettle();
    expect(repo.added.single['productId'], 'p1');
    expect(repo.added.single['quantity'], 1);
    expect(repo.added.single['lens'], <String, dynamic>{
      'visionId': 'v-single',
      'coatingIds': <String>['c-blue'],
      'prescriptionLater': true,
    });
  });

  testWidgets('the undo note goes away by itself', (WidgetTester tester) async {
    // Since Flutter 3.32 a snack bar with an action stays until tapped unless
    // it says otherwise; the bag's "Removed … Undo" note sat there for good.
    final _FakeCartRepo repo = _FakeCartRepo(
      _cart(<CartLine>[_withLens, _frameOnly]),
    );
    await _pump(tester, cart: repo);
    await tester.tap(find.byKey(const Key('remove-line-l1')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('remove-line-remove')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('bag-undo-remove')), findsOneWidget);

    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('bag-undo-remove')), findsNothing);
  });

  test('an item that is gone already leaves the bag, in plain words', () async {
    final _FakeCartRepo repo = _FakeCartRepo(_cart(<CartLine>[_frameOnly]));
    final ProviderContainer c = ProviderContainer(
      overrides: [
        authControllerProvider.overrideWith(_Auth.new),
        cartRepositoryProvider.overrideWithValue(repo),
      ],
    );
    addTearDown(c.dispose);
    await c.read(cartControllerProvider.future);
    // Ordered on another phone.
    repo.cart = _cart(const <CartLine>[]);
    final CartActionResult result = await c
        .read(cartControllerProvider.notifier)
        .setQuantity('l2', 3);
    expect(result.message, 'That item is no longer in your bag.');
    expect(c.read(cartControllerProvider).value?.lines, isEmpty);
  });

  testWidgets('closing the remove sheet removes nothing', (
    WidgetTester tester,
  ) async {
    final _FakeCartRepo repo = _FakeCartRepo(
      _cart(<CartLine>[_withLens, _frameOnly]),
    );
    await _pump(tester, cart: repo);
    await tester.tap(find.byKey(const Key('remove-line-l2')));
    await tester.pumpAndSettle();
    await tester.tapAt(const Offset(20, 20));
    await tester.pumpAndSettle();
    expect(repo.removed, isEmpty);
    expect(find.byKey(const Key('bag-line-l2')), findsOneWidget);
  });

  testWidgets('move to wishlist saves it, then takes it out of the bag', (
    WidgetTester tester,
  ) async {
    final _FakeCartRepo repo = _FakeCartRepo(
      _cart(<CartLine>[_withLens, _frameOnly]),
    );
    final _FakeWishlistRepo wishlist = _FakeWishlistRepo();
    await _pump(tester, cart: repo, wishlist: wishlist);

    await tester.tap(find.byKey(const Key('remove-line-l2')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('remove-line-wishlist')));
    await tester.pumpAndSettle();

    expect(wishlist.saved, <String>['p2']);
    expect(repo.removed, <String>['l2']);
    expect(find.text('Moved Mombasa Square to your wishlist.'), findsOneWidget);
  });

  testWidgets(
    'an accepted promo code gets its moment, with the server saving',
    (WidgetTester tester) async {
      await _pump(
        tester,
        cart: _FakeCartRepo(_cart(<CartLine>[_frameOnly])),
        promoCodes: true,
      );
      await tester.scrollUntilVisible(
        find.text('Promo code'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.enterText(find.byType(TextField), 'karibu');
      await tester.tap(find.text('Apply'));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('promo-applied-dialog')), findsOneWidget);
      final Finder dialog = find.byKey(const Key('promo-applied-dialog'));
      expect(
        find.descendant(of: dialog, matching: find.text('KARIBU applied')),
        findsOneWidget,
      );
      expect(
        find.descendant(of: dialog, matching: find.textContaining('You save')),
        findsOneWidget,
      );
      await tester.tap(find.text('Back to my bag'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('promo-applied-dialog')), findsNothing);
    },
  );

  testWidgets('the sticky bar names the default address and switches to '
      'collection from the sheet', (WidgetTester tester) async {
    await _pump(
      tester,
      cart: _FakeCartRepo(_cart(<CartLine>[_frameOnly])),
      saved: <SavedAddress>[_home],
    );
    expect(find.textContaining('3 Ngong Rd'), findsOneWidget);

    await tester.tap(find.byKey(const Key('bag-delivery-row')));
    await tester.pumpAndSettle();
    expect(find.text('How would you like it?'), findsOneWidget);
    expect(find.byKey(const Key('saved-address-home')), findsOneWidget);

    await tester.tap(find.byKey(const Key('delivery-mode-pickup')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('choose-branch')), findsOneWidget);

    await tester.tap(find.byKey(const Key('delivery-choice-done')));
    await tester.pumpAndSettle();
    expect(find.textContaining('Choose a branch'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
