import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/orders/data/orders_repository.dart';
import 'package:optex_mobile/features/orders/domain/cancellation.dart';
import 'package:optex_mobile/features/orders/domain/order.dart';
import 'package:optex_mobile/features/orders/domain/order_tracking.dart';
import 'package:optex_mobile/features/orders/state/orders_providers.dart';
import 'package:optex_mobile/features/orders/ui/order_detail_screen.dart';
import 'package:optex_mobile/features/orders/ui/order_tracking_screen.dart';
import 'package:optex_mobile/features/support/whatsapp.dart';

/// S20: order detail — pickup vs delivery, the progress hero, help, and no
/// overflow on a 375 × 812 phone.
class _FakeOrders extends Fake implements OrdersRepository {
  _FakeOrders(this.order, this.track);

  final OrderDetail order;
  final OrderTracking track;

  @override
  Future<OrderDetail> detail(String orderId) async => order;

  @override
  Future<OrderTracking> tracking(String orderId) async => track;

  @override
  Future<CancellationStatus> cancellationStatus(String orderId) async =>
      CancellationStatus.fromJson(<String, dynamic>{
        'orderId': orderId,
        'canRequest': true,
        'windowHours': 24,
      });
}

Map<String, dynamic> _detail({
  required Map<String, dynamic> shipping,
  Map<String, dynamic>? delivery,
  num shippingKes = 300,
  num refundedKes = 0,
  String paymentStatus = 'paid',
}) => <String, dynamic>{
  'id': 'o-1',
  'orderNumber': 'OPX-20261209-0042',
  'status': 'processing',
  'paymentStatus': paymentStatus,
  'paymentMethod': 'mpesa',
  'paymentReference': 'QK12AB34CD',
  'subtotalKes': 13500,
  'discountKes': 0,
  'vatKes': 2160,
  'shippingKes': shippingKes,
  'totalKes': 15960,
  'refundedKes': refundedKes,
  'createdAt': '2026-12-09T06:00:00Z',
  'shipping': shipping,
  'delivery': delivery,
  'items': <dynamic>[
    <String, dynamic>{
      'id': 'i1',
      'productId': 'p1',
      'quantity': 1,
      'unitPriceKes': 3500,
      'lineTotalKes': 11000,
      'lensPriceKes': 7500,
      'product': <String, dynamic>{
        'id': 'p1',
        'slug': 'nairobi-classic',
        'name': 'Nairobi Classic Rectangle Frame in Matte Black Acetate',
        'brand': 'Optex Signature',
        'image': null,
      },
      'lens': <String, dynamic>{
        'vision': <String, dynamic>{
          'id': 'v1',
          'name': 'Progressive',
          'priceKes': 6000,
        },
        'coatings': <dynamic>[
          <String, dynamic>{'id': 'c1', 'name': 'Blue-light filter'},
        ],
        'requiresPrescription': true,
        'prescriptionLater': true,
        'lensPriceKes': 7500,
      },
    },
    <String, dynamic>{
      'id': 'i2',
      'productId': 'p2',
      'quantity': 2,
      'unitPriceKes': 1250,
      'lineTotalKes': 2500,
      'product': <String, dynamic>{
        'id': 'p2',
        'slug': 'case',
        'name': 'Hard case',
        'image': null,
      },
    },
  ],
};

OrderTracking _tracking() => OrderTracking.fromJson(<String, dynamic>{
  'orderId': 'o-1',
  'orderNumber': 'OPX-20261209-0042',
  'status': 'processing',
  'paymentStatus': 'paid',
  'cancelled': false,
  'stages': <dynamic>[
    <String, dynamic>{
      'key': 'received',
      'label': 'Received',
      'completed': true,
      'current': false,
      'at': '2026-12-09T06:02:00Z',
    },
    <String, dynamic>{
      'key': 'processing',
      'label': 'Processing',
      'completed': true,
      'current': true,
      'at': '2026-12-09T09:30:00Z',
    },
    <String, dynamic>{
      'key': 'dispatched',
      'label': 'Dispatched',
      'completed': false,
      'current': false,
    },
    <String, dynamic>{
      'key': 'delivered',
      'label': 'Delivered',
      'completed': false,
      'current': false,
    },
  ],
  'history': <dynamic>[
    <String, dynamic>{'status': 'received', 'at': '2026-12-09T06:02:00Z'},
    <String, dynamic>{'status': 'processing', 'at': '2026-12-09T09:30:00Z'},
  ],
});

Widget _app(OrderDetail order, Widget screen) => ProviderScope(
  overrides: [
    ordersRepositoryProvider.overrideWithValue(_FakeOrders(order, _tracking())),
    whatsappNumberProvider.overrideWith((Ref ref) async => '254700000000'),
  ],
  child: MaterialApp(theme: AppTheme.light, home: screen),
);

void _phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(375 * 3, 812 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

Future<void> _scrollThrough(WidgetTester tester) async {
  for (int i = 0; i < 8; i++) {
    await tester.drag(find.byType(ListView).first, const Offset(0, -400));
    await tester.pump(const Duration(milliseconds: 300));
    expect(tester.takeException(), isNull);
  }
}

void main() {
  group('Branch pickup parsing', () {
    test('reads the branch from the "Collect at Optex" line', () {
      final BranchPickup? p = BranchPickup.from(
        shipping: ShippingDetails.fromJson(<String, dynamic>{
          'name': 'Wanjiru',
          'phone': '+254700000001',
          'address': 'Collect at Optex Westlands — Sarit Centre, Ground Floor',
          'city': 'Westlands',
          'county': 'Westlands',
        }),
      );
      expect(p, isNotNull);
      expect(p!.name, 'Westlands');
      expect(p.address, 'Sarit Centre, Ground Floor');
      expect(p.branchId, isNull);
    });

    test('prefers the branch id and name checkout stores', () {
      final BranchPickup? p = BranchPickup.from(
        shipping: ShippingDetails.fromJson(<String, dynamic>{
          'name': 'Otieno',
          'address': 'Collect at Optex Old Name — Moi Avenue',
          'city': 'Old Name',
          'deliveryOption': 'pickup',
          'pickupBranchId': 'b-7',
          'pickupBranchName': 'Mombasa Nyali',
        }),
      );
      expect(p!.name, 'Mombasa Nyali');
      expect(p.branchId, 'b-7');
      expect(p.address, 'Moi Avenue');
    });

    test('a pickup option with free-text address falls back to the city', () {
      final BranchPickup? p = BranchPickup.from(
        shipping: ShippingDetails.fromJson(<String, dynamic>{
          'name': 'Achieng',
          'address': 'Kisumu Mega Plaza',
          'city': 'Kisumu',
        }),
        delivery: OrderDelivery.fromJson(<String, dynamic>{'option': 'pickup'}),
      );
      expect(p!.name, 'Kisumu');
      expect(p.address, 'Kisumu Mega Plaza');
    });

    test('a home delivery is not a pickup', () {
      expect(
        BranchPickup.from(
          shipping: ShippingDetails.fromJson(<String, dynamic>{
            'name': 'Kamau',
            'address': '14 Ngong Road',
            'city': 'Nairobi',
          }),
          delivery: OrderDelivery.fromJson(<String, dynamic>{
            'option': 'delivery',
          }),
        ),
        isNull,
      );
    });
  });

  testWidgets('a pickup order shows the branch, directions and progress, '
      'with no overflow at 375 wide', (WidgetTester tester) async {
    _phone(tester);
    final OrderDetail order = OrderDetail.fromJson(
      _detail(
        shippingKes: 0,
        shipping: <String, dynamic>{
          'name': 'Wanjiru Kamau',
          'phone': '+254700000001',
          'address': 'Collect at Optex Westlands — Sarit Centre, Ground Floor',
          'city': 'Westlands',
          'county': 'Westlands',
        },
      ),
    );
    await tester.pumpWidget(
      _app(order, const OrderDetailScreen(orderId: 'o-1')),
    );
    await tester.pump();
    await tester.pump(const Duration(seconds: 2));

    expect(find.text('Order OPX-20261209-0042'), findsOneWidget);
    expect(find.byKey(const Key('order-detail-receipt')), findsOneWidget);
    expect(find.byKey(const Key('order-detail-progress')), findsOneWidget);
    expect(find.text('See every update'), findsOneWidget);
    expect(tester.takeException(), isNull);

    await tester.scrollUntilVisible(
      find.byKey(const Key('order-detail-pickup')),
      300,
    );
    expect(find.text('Optex Westlands'), findsOneWidget);
    expect(find.text('Sarit Centre, Ground Floor'), findsOneWidget);
    expect(find.byKey(const Key('order-detail-directions')), findsOneWidget);
    expect(find.text("You'll send your prescription later"), findsOneWidget);

    await tester.scrollUntilVisible(find.text('Collection'), 300);
    expect(find.text('Free'), findsOneWidget);

    await tester.scrollUntilVisible(
      find.byKey(const Key('order-help-whatsapp')),
      300,
    );
    await _scrollThrough(tester);
  });

  testWidgets('a delivered-to-door order with a refund, no overflow', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    final OrderDetail order = OrderDetail.fromJson(
      _detail(
        refundedKes: 1200,
        paymentStatus: 'partially_refunded',
        shipping: <String, dynamic>{
          'name': 'Kamau Njoroge',
          'phone': '+254700000002',
          'address': 'Apartment 4B, Riverside Gardens, 14 Riverside Drive',
          'city': 'Nairobi',
          'county': 'Nairobi',
        },
        delivery: <String, dynamic>{
          'option': 'delivery',
          'zone': <String, dynamic>{'id': 'z', 'name': 'Nairobi Metro'},
          'sameDay': true,
        },
      ),
    );
    await tester.pumpWidget(
      _app(order, const OrderDetailScreen(orderId: 'o-1')),
    );
    await tester.pump();
    await tester.pump(const Duration(seconds: 2));

    await tester.scrollUntilVisible(
      find.text('Delivery zone: Nairobi Metro'),
      300,
    );
    expect(find.byKey(const Key('order-detail-pickup')), findsNothing);
    expect(
      find.byKey(const Key('order-detail-delivery-choice')),
      findsOneWidget,
    );

    await tester.scrollUntilVisible(
      find.byKey(const Key('order-detail-refunded')),
      300,
    );
    expect(find.text('Total paid'), findsOneWidget);
    await _scrollThrough(tester);
  });

  testWidgets('tracking lists every recorded update, newest first', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    final OrderDetail order = OrderDetail.fromJson(
      _detail(shipping: <String, dynamic>{'name': 'A', 'city': 'Nairobi'}),
    );
    await tester.pumpWidget(
      _app(order, const OrderTrackingScreen(orderId: 'o-1')),
    );
    await tester.pump();
    await tester.pump(const Duration(seconds: 2));

    expect(find.text('Order progress'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.byKey(const Key('tracking-history')),
      300,
    );
    final Offset newest = tester.getTopLeft(
      find.text('Getting your order ready').last,
    );
    final Offset oldest = tester.getTopLeft(
      find.text('We have your order').last,
    );
    expect(newest.dy, lessThan(oldest.dy));
    await _scrollThrough(tester);
  });

  testWidgets('the order number stays readable at a large text size', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    tester.platformDispatcher.textScaleFactorTestValue = 1.8;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await tester.pumpWidget(
      _app(
        OrderDetail.fromJson(
          _detail(shipping: <String, dynamic>{'name': 'A', 'city': 'Nairobi'}),
        ),
        const OrderDetailScreen(orderId: 'o-1'),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(seconds: 2));

    // It was squeezed into what the total left over, a few points high.
    final Finder number = find.text('OPX-20261209-0042');
    expect(tester.getRect(number).height, greaterThan(20));
    expect(
      tester.getRect(find.text('Total').first).top,
      greaterThan(tester.getRect(number).bottom),
    );
    expect(tester.takeException(), isNull);
  });
}
