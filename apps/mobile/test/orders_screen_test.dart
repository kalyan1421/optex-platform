import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/models/paginated.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/account/state/wishlist_providers.dart';
import 'package:optex_mobile/features/commerce/state/cart_providers.dart';
import 'package:optex_mobile/features/orders/data/orders_repository.dart';
import 'package:optex_mobile/features/orders/domain/order.dart';
import 'package:optex_mobile/features/orders/state/orders_providers.dart';
import 'package:optex_mobile/features/orders/ui/orders_screen.dart';
import 'package:optex_mobile/features/orders/ui/widgets/order_chrome.dart';

/// S19: the Orders tab — skeleton, empty state, month headings, status line,
/// and no overflow on a 375 × 812 phone.
class _FakeOrders extends Fake implements OrdersRepository {
  _FakeOrders(this._answer);

  final Future<Paginated<OrderSummary>> Function() _answer;

  @override
  Future<Paginated<OrderSummary>> list({int page = 1, int pageSize = 20}) =>
      _answer();
}

OrderSummary _order(
  String id,
  String created, {
  String status = 'dispatched',
  String paymentStatus = 'paid',
  String? paymentMethod = 'mpesa',
  int itemCount = 2,
}) => OrderSummary.fromJson(<String, dynamic>{
  'id': id,
  'orderNumber': 'OPX-$id',
  'status': status,
  'paymentStatus': paymentStatus,
  'paymentMethod': paymentMethod,
  'totalKes': 12500,
  'discountKes': 0,
  'itemCount': itemCount,
  'createdAt': created,
  'refundedKes': 0,
  'lines': <dynamic>[
    <String, dynamic>{
      'name': 'Nairobi Classic Rectangle Frame in Matte Black',
      'quantity': 1,
      'lens': <String, dynamic>{
        'vision': <String, dynamic>{
          'id': 'v1',
          'name': 'Progressive',
          'priceKes': 6000,
        },
        'coatings': <dynamic>[
          <String, dynamic>{'id': 'c1', 'name': 'Blue-light filter'},
          <String, dynamic>{'id': 'c2', 'name': 'Anti-glare'},
        ],
        'requiresPrescription': true,
        'prescriptionLater': true,
        'lensPriceKes': 7500,
      },
    },
    <String, dynamic>{'name': 'Hard case', 'quantity': 2, 'lens': null},
    <String, dynamic>{'name': 'Cleaning cloth', 'quantity': 1, 'lens': null},
  ],
});

Paginated<OrderSummary> _page(List<OrderSummary> items) =>
    Paginated<OrderSummary>(
      items: items,
      total: items.length,
      page: 1,
      pageSize: 20,
    );

Widget _app(_FakeOrders repo) => ProviderScope(
  overrides: [
    ordersRepositoryProvider.overrideWithValue(repo),
    wishlistIdsProvider.overrideWithValue(const <String>{}),
    cartItemCountProvider.overrideWithValue(0),
  ],
  child: MaterialApp(theme: AppTheme.light, home: const OrdersScreen()),
);

void _phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(375 * 3, 812 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

void main() {
  testWidgets('first load shows the skeleton, not a spinner', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    final Completer<Paginated<OrderSummary>> pending =
        Completer<Paginated<OrderSummary>>();
    await tester.pumpWidget(_app(_FakeOrders(() => pending.future)));
    await tester.pump();

    expect(find.byType(OrdersSkeleton), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsNothing);
    expect(find.text('Your orders'), findsOneWidget);

    pending.complete(_page(const <OrderSummary>[]));
    await tester.pump(const Duration(milliseconds: 500));
  });

  testWidgets('empty history offers a way to browse frames', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    await tester.pumpWidget(
      _app(_FakeOrders(() async => _page(const <OrderSummary>[]))),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));

    expect(find.text('No orders yet'), findsOneWidget);
    expect(find.text('Browse frames'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('orders sit under month headings with a plain status line, '
      'with no overflow at 375 wide', (WidgetTester tester) async {
    _phone(tester);
    await tester.pumpWidget(
      _app(
        _FakeOrders(
          () async => _page(<OrderSummary>[
            _order('1', '2026-12-08T09:00:00Z'),
            _order(
              '2',
              '2026-11-20T09:00:00Z',
              status: 'delivered',
              itemCount: 1,
            ),
          ]),
        ),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.text('December 2026'), findsOneWidget);
    expect(find.text('November 2026'), findsOneWidget);
    expect(find.text(orderStatusLine('dispatched')), findsOneWidget);
    expect(find.text('Order OPX-1'), findsOneWidget);
    // Two lines shown, the third folded away.
    expect(find.text('and 1 more'), findsWidgets);
    expect(
      find.text('Progressive + Blue-light filter + Anti-glare'),
      findsWidgets,
    );
    expect(tester.takeException(), isNull);
  });

  testWidgets('an unpaid online order keeps its pay-now card', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    final String soon = DateTime.now()
        .add(const Duration(minutes: 40))
        .toUtc()
        .toIso8601String();
    final OrderSummary unpaid = OrderSummary.fromJson(<String, dynamic>{
      ..._toJson(_order('3', '2026-12-09T09:00:00Z')),
      'status': 'pending_payment',
      'paymentStatus': 'pending',
      'expiresAt': soon,
    });
    await tester.pumpWidget(
      _app(_FakeOrders(() async => _page(<OrderSummary>[unpaid]))),
    );
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.byKey(const Key('order-pay-now')), findsOneWidget);
    expect(find.text(orderStatusLine('pending_payment')), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('a saved copy says that it is one, and how old', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    Future<void> show(DateTime? savedAt) async {
      await tester.pumpWidget(const SizedBox());
      await tester.pumpWidget(
        _app(
          _FakeOrders(
            () async => Paginated<OrderSummary>(
              items: <OrderSummary>[_order('1', '2026-12-08T09:00:00Z')],
              total: 1,
              page: 1,
              pageSize: 20,
              savedAt: savedAt,
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(seconds: 1));
    }

    await show(DateTime.now().subtract(const Duration(hours: 3)));
    expect(
      find.text('Saved copy (3h old). Pull down to refresh.'),
      findsOneWidget,
    );
    await show(null);
    expect(find.textContaining('Saved copy'), findsNothing);
    expect(find.text('Order OPX-1'), findsOneWidget);
  });
}

Map<String, dynamic> _toJson(OrderSummary o) => <String, dynamic>{
  'id': o.id,
  'orderNumber': o.orderNumber,
  'status': o.status,
  'paymentStatus': o.paymentStatus,
  'paymentMethod': o.paymentMethod,
  'totalKes': o.totalKes,
  'discountKes': o.discountKes,
  'itemCount': o.itemCount,
  'createdAt': o.createdAt?.toUtc().toIso8601String(),
};
