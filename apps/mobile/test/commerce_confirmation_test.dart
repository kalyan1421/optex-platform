import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:optex_mobile/core/router/routes.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/commerce/data/checkout_repository.dart';
import 'package:optex_mobile/features/commerce/domain/order.dart';
import 'package:optex_mobile/features/commerce/domain/payments_config.dart';
import 'package:optex_mobile/features/commerce/state/checkout_providers.dart';
import 'package:optex_mobile/features/commerce/state/payment_providers.dart';
import 'package:optex_mobile/features/commerce/ui/order_confirmation_screen.dart';
import 'package:optex_mobile/features/commerce/ui/widgets/success_mark.dart';
import 'package:optex_mobile/features/engagement/state/push_providers.dart';

Map<String, dynamic> _order({
  required String status,
  required String paymentStatus,
  required String paymentMethod,
  required Map<String, dynamic> shipping,
}) => <String, dynamic>{
  'id': 'o1',
  'orderNumber': 'OPX-1001',
  'status': status,
  'paymentStatus': paymentStatus,
  'paymentMethod': paymentMethod,
  'totalKes': 8120,
  'subtotalKes': 7000,
  'vatKes': 1120,
  'shippingKes': 0,
  'items': <dynamic>[
    <String, dynamic>{
      'id': 'i1',
      'productId': 'p1',
      'quantity': 1,
      'unitPriceKes': 7000,
      'lineTotalKes': 7000,
      'product': <String, dynamic>{
        'name': 'Nairobi Round Acetate Frame in Tortoiseshell with a Long Name',
      },
    },
  ],
  'shipping': shipping,
};

const Map<String, dynamic> _pickup = <String, dynamic>{
  'name': 'Wanjiru Kamau',
  'phone': '0712345678',
  'address': 'Sarit Centre',
  'city': 'Collect at Westlands',
  'county': 'Nairobi',
  'deliveryOption': 'pickup',
  'pickupBranchId': 'b1',
  'pickupBranchName': 'Westlands',
};

const Map<String, dynamic> _home = <String, dynamic>{
  'name': 'Wanjiru Kamau',
  'phone': '0712345678',
  'address': '3 Ngong Rd',
  'city': 'Nairobi',
  'county': 'Nairobi',
  'deliveryOption': 'delivery',
};

class _Repo extends Fake implements CheckoutRepository {
  _Repo(this.json);

  final Map<String, dynamic> json;

  @override
  Future<Order> fetchOrder(String orderId) async => Order.fromJson(json);
}

/// Push is unavailable in tests; the confirmation must not wait on it.
class _NoPush extends PushController {
  @override
  Future<PushState> build() async => throw StateError('no push in tests');
}

Future<void> _pump(WidgetTester tester, Map<String, dynamic> order) async {
  tester.view.physicalSize = const Size(375, 812);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final GoRouter router = GoRouter(
    initialLocation: Routes.orderConfirmationOf('o1'),
    routes: <RouteBase>[
      GoRoute(
        path: Routes.orderConfirmation,
        builder: (BuildContext context, GoRouterState state) =>
            OrderConfirmationScreen(orderId: state.pathParameters['id']!),
      ),
      GoRoute(
        path: Routes.orderDetail,
        builder: (BuildContext context, GoRouterState state) =>
            Text('detail ${state.pathParameters['id']}'),
      ),
      GoRoute(
        path: Routes.shop,
        builder: (BuildContext context, GoRouterState state) =>
            const Text('shop'),
      ),
    ],
  );
  addTearDown(router.dispose);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        checkoutRepositoryProvider.overrideWithValue(_Repo(order)),
        paymentsConfigProvider.overrideWith(
          (Ref ref) async => PaymentsConfig.fallback,
        ),
        pushControllerProvider.overrideWith(_NoPush.new),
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

/// Lets the delayed push ask run (and find push unavailable).
Future<void> _drain(WidgetTester tester) async {
  await tester.pump(const Duration(milliseconds: 1300));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('cash order for collection: celebration, number, the branch '
      'and what to pay — no overflow at 375×812', (WidgetTester tester) async {
    await _pump(
      tester,
      _order(
        status: 'received',
        paymentStatus: 'pending',
        paymentMethod: 'cod',
        shipping: _pickup,
      ),
    );
    expect(tester.takeException(), isNull);
    expect(find.byType(SuccessMark), findsOneWidget);
    expect(find.text('Order placed'), findsOneWidget);
    expect(find.text('OPX-1001'), findsOneWidget);
    expect(find.text('Collect at Optex Westlands'), findsOneWidget);
    expect(find.textContaining('at the counter'), findsOneWidget);

    await tester.drag(find.byType(ListView), const Offset(0, -2000));
    await tester.pumpAndSettle();
    expect(find.text('Collection'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await _drain(tester);
  });

  testWidgets('Track order opens the order', (WidgetTester tester) async {
    await _pump(
      tester,
      _order(
        status: 'received',
        paymentStatus: 'paid',
        paymentMethod: 'mpesa',
        shipping: _home,
      ),
    );
    expect(find.text('Thank you — it’s paid'), findsOneWidget);
    expect(find.text('We send it to you'), findsOneWidget);
    expect(find.textContaining('Paid by M-Pesa'), findsOneWidget);
    await _drain(tester);

    await tester.tap(find.byKey(const Key('confirmation-track-order')));
    await tester.pumpAndSettle();
    expect(find.text('detail o1'), findsOneWidget);
  });

  testWidgets('an unpaid online order waits, without a celebration', (
    WidgetTester tester,
  ) async {
    await _pump(
      tester,
      _order(
        status: 'pending_payment',
        paymentStatus: 'pending',
        paymentMethod: 'mpesa',
        shipping: _home,
      ),
    );
    expect(find.byType(SuccessMark), findsNothing);
    expect(find.text('Waiting for payment'), findsOneWidget);
    expect(find.text('Finish paying'), findsOneWidget);
    await _drain(tester);
  });

  testWidgets('a cancelled order says so and lists no next steps', (
    WidgetTester tester,
  ) async {
    await _pump(
      tester,
      _order(
        status: 'cancelled',
        paymentStatus: 'pending',
        paymentMethod: 'mpesa',
        shipping: _home,
      ),
    );
    expect(find.text('Order cancelled'), findsOneWidget);
    expect(find.byKey(const Key('confirmation-next-steps')), findsNothing);
    await _drain(tester);
  });

  for (final SuccessBurst burst in SuccessBurst.values) {
    testWidgets('the success mark plays through with a $burst burst', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: Center(child: SuccessMark(burst: burst)),
          ),
        ),
      );
      for (int i = 0; i < 15; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    });
  }

  test('the success mark draws in phases', () {
    expect(SuccessMarkPainter.phase(0, 0.3, 0.55), 0);
    expect(SuccessMarkPainter.phase(0.425, 0.3, 0.55), closeTo(0.5, 1e-9));
    expect(SuccessMarkPainter.phase(1, 0.3, 0.55), 1);
  });
}
