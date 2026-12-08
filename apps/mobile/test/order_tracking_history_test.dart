import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/orders/domain/order_tracking.dart';
import 'package:optex_mobile/features/orders/ui/widgets/tracking_timeline.dart';

/// SPEC-12 A: real per-stage dates on the tracking screen.
void main() {
  final Map<String, dynamic> json = <String, dynamic>{
    'orderId': 'o1',
    'orderNumber': 'OPT-1',
    'status': 'dispatched',
    'paymentStatus': 'paid',
    'cancelled': false,
    'stages': <Map<String, dynamic>>[
      <String, dynamic>{
        'key': 'received',
        'label': 'Received',
        'completed': true,
        'current': false,
        'at': '2026-12-09T06:02:00.000Z',
      },
      <String, dynamic>{
        'key': 'processing',
        'label': 'Processing',
        'completed': true,
        'current': false,
        'at': '2026-12-09T08:30:00.000Z',
      },
      <String, dynamic>{
        'key': 'dispatched',
        'label': 'Dispatched',
        'completed': true,
        'current': true,
        'at': '2026-12-10T11:15:00.000Z',
      },
      <String, dynamic>{
        'key': 'delivered',
        'label': 'Delivered',
        'completed': false,
        'current': false,
        'at': null,
      },
    ],
    'history': <Map<String, dynamic>>[
      <String, dynamic>{
        'status': 'pending_payment',
        'at': '2026-12-09T06:00:00.000Z',
      },
      <String, dynamic>{'status': 'received', 'at': '2026-12-09T06:02:00.000Z'},
      <String, dynamic>{'status': 'bogus', 'at': 'not-a-date'},
    ],
  };

  group('Order status history (SPEC-12 A)', () {
    test('parses per-stage dates and history', () {
      final OrderTracking t = OrderTracking.fromJson(json);
      expect(t.stages[0].at, DateTime.utc(2026, 12, 9, 6, 2));
      expect(t.stages[3].at, isNull);
      expect(t.history.length, 2, reason: 'malformed entries are dropped');
      expect(t.history.first.status, 'pending_payment');
      expect(t.cancelledAt, isNull);
    });

    test('older servers without dates still parse', () {
      final OrderTracking t = OrderTracking.fromJson(<String, dynamic>{
        'orderId': 'o2',
        'stages': <Map<String, dynamic>>[
          <String, dynamic>{
            'key': 'received',
            'label': 'Received',
            'completed': true,
          },
        ],
      });
      expect(t.stages.single.at, isNull);
      expect(t.history, isEmpty);
    });

    test('cancelledAt comes from history', () {
      final OrderTracking t = OrderTracking.fromJson(<String, dynamic>{
        'orderId': 'o3',
        'cancelled': true,
        'history': <Map<String, dynamic>>[
          <String, dynamic>{'status': 'received', 'at': '2026-12-09T06:00:00Z'},
          <String, dynamic>{
            'status': 'cancelled',
            'at': '2026-12-09T07:00:00Z',
          },
        ],
      });
      expect(t.cancelledAt, DateTime.utc(2026, 12, 9, 7));
    });

    test('stamps are in Nairobi time', () {
      // 06:02 UTC is 09:02 in Nairobi (UTC+3).
      expect(
        formatStageStamp(DateTime.utc(2026, 12, 9, 6, 2)),
        '9 Dec 2026, 9:02 AM',
      );
    });

    testWidgets('reached stages show their date; unreached show none', (
      WidgetTester tester,
    ) async {
      final OrderTracking t = OrderTracking.fromJson(json);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: TrackingTimeline(stages: t.stages)),
        ),
      );
      expect(
        find.byKey(const ValueKey<String>('stage-at-received')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey<String>('stage-at-processing')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey<String>('stage-at-dispatched')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey<String>('stage-at-delivered')),
        findsNothing,
      );
      expect(find.text('10 Dec 2026, 2:15 PM'), findsOneWidget);
    });
  });
}
