import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/catalog/domain/lens_option.dart';
import 'package:optex_mobile/features/commerce/domain/lens_summary.dart';
import 'package:optex_mobile/features/commerce/domain/payments_config.dart';
import 'package:optex_mobile/features/commerce/ui/widgets/change_lenses_sheet.dart';
import 'package:optex_mobile/features/orders/domain/order.dart';
import 'package:optex_mobile/features/orders/ui/widgets/order_card.dart';

Map<String, dynamic> _lens({String? prescriptionId}) => <String, dynamic>{
  'vision': <String, dynamic>{
    'id': 'v1',
    'code': 'single_vision',
    'name': 'Single vision',
    'priceKes': 2500,
  },
  'coatings': <dynamic>[
    <String, dynamic>{
      'id': 'c1',
      'code': 'anti_glare',
      'name': 'Anti-glare',
      'priceKes': 1000,
    },
  ],
  'requiresPrescription': true,
  'prescriptionId': prescriptionId,
  'prescriptionLater': prescriptionId == null,
  'lensPriceKes': 3500,
};

void main() {
  group('order lens parsing', () {
    test('OrderItem carries the frozen lens choice and lens price', () {
      final OrderItem item = OrderItem.fromJson(<String, dynamic>{
        'id': 'i1',
        'productId': 'p1',
        'quantity': 1,
        'unitPriceKes': 7000,
        'lineTotalKes': 7000,
        'lensOption': null,
        'lens': _lens(prescriptionId: 'rx1'),
        'lensPriceKes': 3500,
      });
      expect(item.lensPriceKes, 3500);
      expect(item.lens, isNotNull);
      expect(item.lens!.title, contains('Single vision + Anti-glare'));
      expect(item.lens!.title, contains('3,500'));
      expect(item.lens!.prescriptionNote, 'Prescription on file');
      expect(item.lens!.visionId, 'v1');
      expect(item.lens!.coatingIds, <String>['c1']);
    });

    test('a frame sold as is has no lens', () {
      final OrderItem item = OrderItem.fromJson(<String, dynamic>{
        'id': 'i1',
        'quantity': 1,
      });
      expect(item.lens, isNull);
      expect(item.lensPriceKes, 0);
    });

    test('OrderSummary parses the thumbnail and per-line lenses', () {
      final OrderSummary s = OrderSummary.fromJson(<String, dynamic>{
        'id': 'o1',
        'orderNumber': 'OPX-1',
        'status': 'received',
        'paymentStatus': 'paid',
        'totalKes': 7000,
        'discountKes': 0,
        'itemCount': 1,
        'image': '/products/aviator/front.webp',
        'lines': <dynamic>[
          <String, dynamic>{
            'name': 'Aviator',
            'quantity': 1,
            'lens': _lens(),
            'lensPriceKes': 3500,
          },
          <String, dynamic>{
            'name': 'Case',
            'quantity': 1,
            'lens': null,
            'lensPriceKes': 0,
          },
        ],
      });
      expect(s.image, '/products/aviator/front.webp');
      expect(s.lines, hasLength(2));
      expect(s.lines.first.lens!.prescriptionNote, contains('later'));
      expect(s.lines.last.lens, isNull);
    });

    test('an older API without image/lines still parses', () {
      final OrderSummary s = OrderSummary.fromJson(<String, dynamic>{
        'id': 'o1',
      });
      expect(s.image, isNull);
      expect(s.lines, isEmpty);
    });
  });

  testWidgets('OrderCard shows each line with lenses', (
    WidgetTester tester,
  ) async {
    final OrderSummary order = OrderSummary.fromJson(<String, dynamic>{
      'id': 'o1',
      'orderNumber': 'OPX-1',
      'status': 'received',
      'paymentStatus': 'paid',
      'totalKes': 7000,
      'itemCount': 2,
      'lines': <dynamic>[
        <String, dynamic>{
          'name': 'Aviator',
          'quantity': 1,
          'lens': _lens(),
          'lensPriceKes': 3500,
        },
        <String, dynamic>{'name': 'Round', 'quantity': 1, 'lens': null},
      ],
    });
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: OrderCard(order: order, onOpen: () {}, onTrack: () {}),
        ),
      ),
    );
    // Each line by name; only the line with lenses carries a lens chip, and
    // the chip names the lenses without repeating their price.
    expect(find.text('Aviator'), findsOneWidget);
    expect(find.text('Round'), findsOneWidget);
    expect(find.byKey(const Key('order-card-lens')), findsOneWidget);
    expect(find.text('Single vision + Anti-glare'), findsOneWidget);
  });

  group('Change lenses seeding', () {
    const LensOption single = LensOption(
      id: 'v1',
      code: 'single_vision',
      kind: 'vision',
      name: 'Single vision',
      priceKes: 2500,
      requiresPrescription: true,
    );
    const LensOption antiGlare = LensOption(
      id: 'c1',
      code: 'anti_glare',
      kind: 'coating',
      name: 'Anti-glare',
      priceKes: 1000,
      requiresPrescription: false,
    );

    test('reopens the picker on the line\'s current choice', () {
      final LensChoice? choice = lensChoiceFromSummary(
        LensSummary.fromJson(_lens(prescriptionId: 'rx1')),
        const <LensOption>[single, antiGlare],
      );
      expect(choice, isNotNull);
      expect(choice!.vision.id, 'v1');
      expect(choice.coatings.map((LensOption o) => o.id), <String>['c1']);
      expect(choice.prescriptionId, 'rx1');
    });

    test('a retired lens type gives no seed', () {
      expect(
        lensChoiceFromSummary(LensSummary.fromJson(_lens()), const <LensOption>[
          antiGlare,
        ]),
        isNull,
      );
    });
  });

  group('PaymentsConfig.promoCodes', () {
    test('is off unless the server says exactly true', () {
      expect(
        PaymentsConfig.fromJson(<String, dynamic>{'mode': 'mock'}).promoCodes,
        isFalse,
      );
      expect(
        PaymentsConfig.fromJson(<String, dynamic>{
          'mode': 'mock',
          'promoCodes': 'true',
        }).promoCodes,
        isFalse,
      );
      expect(
        PaymentsConfig.fromJson(<String, dynamic>{
          'mode': 'mock',
          'promoCodes': true,
        }).promoCodes,
        isTrue,
      );
      expect(PaymentsConfig.fallback.promoCodes, isFalse);
    });
  });
}
