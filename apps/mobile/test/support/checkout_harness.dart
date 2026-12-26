// Shared set-up for checkout widget tests: a signed-in customer, one bag
// line, fake repositories and a router with the confirmation route.
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:optex_mobile/core/auth/auth_models.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/core/router/routes.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/account/state/branch_providers.dart';
import 'package:optex_mobile/features/commerce/data/cart_repository.dart';
import 'package:optex_mobile/features/commerce/data/checkout_repository.dart';
import 'package:optex_mobile/features/commerce/domain/cart.dart';
import 'package:optex_mobile/features/commerce/domain/checkout_draft.dart';
import 'package:optex_mobile/features/commerce/domain/delivery_options.dart';
import 'package:optex_mobile/features/commerce/domain/lens_summary.dart';
import 'package:optex_mobile/features/commerce/domain/order.dart';
import 'package:optex_mobile/features/commerce/domain/payments_config.dart';
import 'package:optex_mobile/features/commerce/state/cart_providers.dart';
import 'package:optex_mobile/features/commerce/state/checkout_providers.dart';
import 'package:optex_mobile/features/commerce/state/payment_providers.dart';
import 'package:optex_mobile/features/commerce/ui/checkout_screen.dart';
import 'package:optex_mobile/features/commerce/ui/widgets/selectable_card.dart';

const Cart checkoutCart = Cart(
  cartId: 'c1',
  lines: <CartLine>[
    CartLine(
      id: 'l1',
      productId: 'p1',
      quantity: 1,
      product: CartProduct(
        id: 'p1',
        slug: 'nairobi-round',
        name: 'Nairobi Round Acetate Frame in Tortoiseshell with a Long Name',
      ),
      lineTotalKes: 7000,
      lens: LensSummary(
        visionId: 'v1',
        visionName: 'Single vision',
        visionPriceKes: 3500,
        coatings: <({String name, num priceKes})>[],
        lensPriceKes: 3500,
        requiresPrescription: true,
        prescriptionOnFile: true,
        prescriptionLater: false,
      ),
    ),
  ],
  itemCount: 1,
  subtotalKes: 7000,
  discountKes: 0,
  vatKes: 1120,
  totalKes: 8120,
  delivery: DeliveryQuote(
    deliveryFeeKes: 0,
    flatFeeKes: 300,
    freeOverKes: 5000,
    freeDelivery: true,
    remainingForFreeKes: 0,
    pickupInStore: true,
    nairobiSameDay: false,
  ),
);

SavedAddress savedAddress(String id, String street, {bool isDefault = false}) =>
    SavedAddress(
      id: id,
      isDefault: isDefault,
      label: id,
      shipping: ShippingAddress(
        name: 'Wanjiru $id',
        phone: '0712345678',
        address: street,
        city: 'Nairobi',
        county: 'Nairobi',
      ),
    );

const PickupBranch westlandsBranch = PickupBranch(
  id: 'b-westlands',
  name: 'Westlands',
  address: 'Sarit Centre',
  town: 'Nairobi',
  hours: <int, ({String open, String close})>{
    1: (open: '09:00', close: '18:00'),
    2: (open: '09:00', close: '18:00'),
    3: (open: '09:00', close: '18:00'),
    4: (open: '09:00', close: '18:00'),
    5: (open: '09:00', close: '18:00'),
    6: (open: '10:00', close: '16:00'),
  },
);

class FakeCheckoutCartRepo extends Fake implements CartRepository {
  /// What the server's bag holds now. An order empties it.
  Cart cart = checkoutCart;

  /// Set to make reading the bag fail.
  Object? error;

  @override
  Future<Cart> fetch() async {
    if (error case final Object e) throw e;
    return cart;
  }
}

Map<String, dynamic> orderJson({
  String id = 'o1',
  String status = 'received',
  String paymentStatus = 'pending',
  String method = 'cod',
  DateTime? createdAt,
}) => <String, dynamic>{
  'id': id,
  'orderNumber': 'OPX-1001',
  'status': status,
  'paymentStatus': paymentStatus,
  'paymentMethod': method,
  'totalKes': 8120,
  'items': <dynamic>[],
  'createdAt': ?createdAt?.toUtc().toIso8601String(),
};

class FakeCheckoutRepo extends Fake implements CheckoutRepository {
  final List<Map<String, Object?>> placed = <Map<String, Object?>>[];

  /// What the server says about an order now.
  Order? current;

  /// The customer's latest order, as `GET /orders` lists it.
  Order? newest;

  /// Runs in place of answering a checkout, one per attempt: throw from it to
  /// refuse the order or to lose the answer. Empty: orders go through.
  final List<void Function()> onPlace = <void Function()>[];

  @override
  Future<Order?> newestOrder() async => newest;

  @override
  Future<Order> fetchOrder(String id) async => current!;

  @override
  Future<CheckoutResult> placeOrder({
    required PaymentMethodOption method,
    required ShippingAddress address,
    required DeliveryOption delivery,
    String? promoCode,
    String? pickupStationId,
    String? pickupBranchId,
    bool sameDay = false,
  }) async {
    placed.add(<String, Object?>{
      'method': method,
      'address': address,
      'delivery': delivery,
      'pickupBranchId': pickupBranchId,
    });
    if (onPlace.isNotEmpty) onPlace.removeAt(0)();
    return CheckoutResult.fromJson(<String, dynamic>{
      'order': <String, dynamic>{
        'id': 'o1',
        'orderNumber': 'OPX-1001',
        'status': 'received',
        'paymentStatus': 'pending',
        'paymentMethod': 'cod',
        'totalKes': 8120,
        'items': <dynamic>[],
      },
      'payment': <String, dynamic>{},
    });
  }
}

class SignedInAuth extends AuthController {
  @override
  AuthState build() => const AuthState(
    status: AuthStatus.authenticated,
    user: AuthUser(id: 'u1', fullName: 'Wanjiru Kamau'),
  );
}

/// Checkout already holding [_order], as after leaving a payment half done.
class _HoldingCheckout extends CheckoutController {
  _HoldingCheckout(this._order);

  final Order _order;

  @override
  CheckoutState build() {
    super.build();
    return CheckoutState(method: PaymentMethodOption.mpesa, order: _order);
  }
}

Future<void> pumpCheckout(
  WidgetTester tester, {
  List<SavedAddress> saved = const <SavedAddress>[],
  String? lastUsed,
  FakeCheckoutRepo? checkout,
  FakeCheckoutCartRepo? bag,
  Order? holding,
  Future<List<SavedAddress>> Function()? addresses,
  Future<DeliveryOptions> Function()? delivery,
  Future<PaymentsConfig> Function()? payments,
}) async {
  tester.view.physicalSize = const Size(375, 812);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final GoRouter router = GoRouter(
    initialLocation: Routes.checkout,
    routes: <RouteBase>[
      GoRoute(
        path: Routes.checkout,
        builder: (BuildContext context, GoRouterState state) =>
            const CheckoutScreen(),
      ),
      GoRoute(
        path: Routes.orderConfirmation,
        builder: (BuildContext context, GoRouterState state) =>
            Text('confirmation ${state.pathParameters['id']}'),
      ),
      GoRoute(
        path: Routes.orders,
        builder: (BuildContext context, GoRouterState state) =>
            const Text('my orders'),
      ),
    ],
  );
  addTearDown(router.dispose);
  await tester.pumpWidget(
    ProviderScope(
      retry: (int _, Object _) => null,
      overrides: [
        authControllerProvider.overrideWith(SignedInAuth.new),
        if (holding != null)
          checkoutControllerProvider.overrideWith(
            () => _HoldingCheckout(holding),
          ),
        cartRepositoryProvider.overrideWithValue(bag ?? FakeCheckoutCartRepo()),
        checkoutRepositoryProvider.overrideWithValue(
          checkout ?? FakeCheckoutRepo(),
        ),
        paymentsConfigProvider.overrideWith(
          (Ref ref) async => payments != null
              ? await payments()
              : const PaymentsConfig(
                  mode: 'live',
                  methods: <String>['cod', 'mpesa', 'pesapal'],
                ),
        ),
        deliveryOptionsProvider.overrideWith(
          (Ref ref) async =>
              delivery != null ? await delivery() : DeliveryOptions.none,
        ),
        savedAddressesProvider.overrideWith(
          (Ref ref) async => addresses != null ? await addresses() : saved,
        ),
        lastUsedAddressIdProvider.overrideWith((Ref ref) async => lastUsed),
        pickupBranchesProvider.overrideWith(
          (Ref ref) async => const <PickupBranch>[westlandsBranch],
        ),
        pickupOriginProvider.overrideWith((Ref ref) async => null),
        branchClosureProvider.overrideWith(
          (Ref ref, BranchDay day) async => null,
        ),
      ],
      child: MaterialApp.router(
        theme: AppTheme.light,
        routerConfig: router,
        builder: (BuildContext context, Widget? child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(disableAnimations: true),
          child: child!,
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

bool selected(WidgetTester tester, String key) =>
    tester.widget<SelectableCard>(find.byKey(Key(key))).selected;
