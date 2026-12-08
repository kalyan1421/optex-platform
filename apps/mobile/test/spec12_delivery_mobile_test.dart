import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/commerce/domain/checkout_draft.dart';
import 'package:optex_mobile/features/commerce/domain/delivery_options.dart';
import 'package:optex_mobile/features/legal/legal_links.dart';
import 'package:optex_mobile/features/orders/domain/order.dart';
import 'package:optex_mobile/features/orders/ui/order_receipt_screen.dart';
import 'package:optex_mobile/features/support/whatsapp.dart';

/// SPEC-12 F (mobile): delivery fee mirror, order delivery parsing, receipt
/// text, WhatsApp button visibility and the FAQ link.

class _FakeSupport implements SupportContactRepository {
  _FakeSupport(this._answer);

  final Future<String?> Function() _answer;

  @override
  Future<String?> whatsappNumber() => _answer();
}

Widget _whatsapp(Future<String?> Function() answer) => ProviderScope(
  overrides: [
    supportContactRepositoryProvider.overrideWithValue(_FakeSupport(answer)),
  ],
  child: const MaterialApp(home: Scaffold(body: WhatsAppButton())),
);

DeliveryOptions _withZones() => DeliveryOptions.fromJson(<String, dynamic>{
  'flatFeeKes': 300,
  'freeOverKes': 5000,
  'pickupInStore': true,
  'zones': <Map<String, dynamic>>[
    <String, dynamic>{
      'id': 'z-nbi',
      'name': 'Nairobi',
      'counties': <String>['Nairobi', 'Kiambu County'],
      'feeKes': 250,
      'freeFromKes': 4000,
      'sameDayAvailable': true,
      'sameDayFeeKes': 200,
      'sameDayCutoff': '14:00',
      'sameDayOpenNow': true,
    },
    <String, dynamic>{
      'id': 'z-coast',
      'name': 'Coast',
      'counties': <String>['Mombasa'],
      'feeKes': 600,
      'freeFromKes': null,
      'sameDayAvailable': true,
      'sameDayFeeKes': 300,
      'sameDayCutoff': '10:00',
      'sameDayOpenNow': false,
    },
  ],
  'stations': <Map<String, dynamic>>[
    <String, dynamic>{
      'id': 's-1',
      'zoneId': 'z-coast',
      'zoneName': 'Coast',
      'name': 'Mombasa CBD',
      'address': 'Moi Avenue',
      'provider': 'Wells Fargo',
      'lat': null,
      'lng': null,
    },
  ],
});

void main() {
  group('normaliseCounty', () {
    test('case, spaces and a trailing "county" do not matter', () {
      expect(normaliseCounty('  Nairobi   County '), 'nairobi');
      expect(normaliseCounty('NAIROBI'), 'nairobi');
      expect(normaliseCounty('Tharaka  Nithi'), 'tharaka nithi');
      expect(normaliseCounty(null), '');
    });
  });

  group('fee mirror with no zones = today\'s flat fee exactly', () {
    final DeliveryOptions none = DeliveryOptions.fromJson(<String, dynamic>{
      'flatFeeKes': 300,
      'freeOverKes': 5000,
      'pickupInStore': true,
      'zones': <dynamic>[],
      'stations': <dynamic>[],
    });

    for (final num subtotal in <num>[0, 1, 2999.99, 4999.99, 5000, 12000]) {
      test('delivery at KES $subtotal', () {
        expect(
          none.feeFor(
            option: DeliveryOption.delivery,
            subtotalKes: subtotal,
            county: 'Nairobi',
            sameDay: true,
          ),
          subtotal >= 5000 ? 0 : 300,
        );
      });
    }

    test('branch pickup is free; no stations or same-day offered', () {
      expect(none.feeFor(option: DeliveryOption.pickup, subtotalKes: 100), 0);
      expect(none.hasStations, isFalse);
      expect(none.sameDayOfferedFor('Nairobi'), isFalse);
    });

    test('a garbage or failed response falls back to no zones', () {
      final DeliveryOptions o = DeliveryOptions.fromJson('nope');
      expect(o.hasZones, isFalse);
      expect(o.feeFor(option: DeliveryOption.delivery, subtotalKes: 100), 300);
    });
  });

  group('fee mirror with zones', () {
    final DeliveryOptions o = _withZones();

    test('county picks the zone (normalised)', () {
      expect(o.zoneForCounty('kiambu')?.id, 'z-nbi');
      expect(o.zoneForCounty('Mombasa County')?.id, 'z-coast');
      expect(o.zoneForCounty('Kisumu'), isNull);
    });

    test('zone fee, zone free threshold, and flat fee outside every zone', () {
      expect(
        o.feeFor(
          option: DeliveryOption.delivery,
          subtotalKes: 1000,
          county: 'Nairobi',
        ),
        250,
      );
      expect(
        o.feeFor(
          option: DeliveryOption.delivery,
          subtotalKes: 4000,
          county: 'Nairobi',
        ),
        0,
      );
      // No free threshold in this zone.
      expect(
        o.feeFor(
          option: DeliveryOption.delivery,
          subtotalKes: 99999,
          county: 'Mombasa',
        ),
        600,
      );
      expect(
        o.feeFor(
          option: DeliveryOption.delivery,
          subtotalKes: 1000,
          county: 'Kisumu',
        ),
        300,
      );
    });

    test('same-day adds its fee only while the zone offers it', () {
      expect(o.sameDayOfferedFor('Nairobi'), isTrue);
      expect(
        o.feeFor(
          option: DeliveryOption.delivery,
          subtotalKes: 1000,
          county: 'Nairobi',
          sameDay: true,
        ),
        450,
      );
      // Free base, same-day fee still charged.
      expect(
        o.feeFor(
          option: DeliveryOption.delivery,
          subtotalKes: 4500,
          county: 'Nairobi',
          sameDay: true,
        ),
        200,
      );
      // Past the cutoff in Mombasa.
      expect(o.sameDayOfferedFor('Mombasa'), isFalse);
      expect(
        o.feeFor(
          option: DeliveryOption.delivery,
          subtotalKes: 1000,
          county: 'Mombasa',
          sameDay: true,
        ),
        600,
      );
    });

    test('station is priced by its zone; unpicked station has no price', () {
      expect(
        o.feeFor(
          option: DeliveryOption.station,
          subtotalKes: 1000,
          stationId: 's-1',
          sameDay: true,
        ),
        600,
      );
      expect(
        o.feeFor(option: DeliveryOption.station, subtotalKes: 1000),
        isNull,
      );
    });

    test('station shipping payload names the station and zone', () {
      final ShippingAddress a = o.stations.single.toShipping(
        name: 'Jane',
        phone: '0712345678',
      );
      expect(a.address, 'Collect at Wells Fargo Mombasa CBD — Moi Avenue');
      expect(a.city, 'Mombasa CBD');
      expect(a.county, 'Coast');
    });
  });

  group('order delivery parsing', () {
    Map<String, dynamic> order(Object? delivery) => <String, dynamic>{
      'id': 'o-1',
      'orderNumber': 'OPX-1',
      'status': 'received',
      'paymentStatus': 'paid',
      'paymentMethod': 'mpesa',
      'paymentReference': 'QK12AB',
      'subtotalKes': 3500,
      'vatKes': 560,
      'shippingKes': 600,
      'totalKes': 4660,
      'items': <dynamic>[],
      'delivery': delivery,
    };

    test('older API without `delivery` parses to null', () {
      final OrderDetail d = OrderDetail.fromJson(
        order(null)..remove('delivery'),
      );
      expect(d.delivery, isNull);
    });

    test('pickup station renders its summary line', () {
      final OrderDetail d = OrderDetail.fromJson(
        order(<String, dynamic>{
          'option': 'station',
          'zone': <String, dynamic>{'id': 'z', 'name': 'Coast'},
          'pickupStation': <String, dynamic>{
            'id': 's',
            'name': 'Mombasa CBD',
            'address': 'Moi Avenue',
            'provider': 'Wells Fargo',
          },
          'sameDay': false,
        }),
      );
      expect(
        d.delivery?.summary,
        'Pickup station: Mombasa CBD, Moi Avenue (Wells Fargo)',
      );
      expect(d.paymentReference, 'QK12AB');
      expect(receiptText(d), contains('Pickup station: Mombasa CBD'));
      expect(receiptText(d), contains('Ref: QK12AB'));
    });

    test('same-day home delivery, and plain delivery has no extra line', () {
      expect(
        OrderDelivery.fromJson(<String, dynamic>{
          'option': 'delivery',
          'zone': null,
          'pickupStation': null,
          'sameDay': true,
        })?.summary,
        'Same-day delivery',
      );
      expect(
        OrderDelivery.fromJson(<String, dynamic>{
          'option': 'delivery',
          'sameDay': false,
        })?.summary,
        isNull,
      );
      expect(OrderDelivery.fromJson('garbage'), isNull);
    });
  });

  group('WhatsApp support number', () {
    test('parses and normalises the contract', () {
      expect(
        parseWhatsappNumber(<String, dynamic>{
          'whatsappNumber': '+254 700 897 007',
        }),
        '254700897007',
      );
      expect(
        parseWhatsappNumber(<String, dynamic>{
          'whatsappNumber': '0712 345 678',
        }),
        '254712345678',
      );
      expect(
        parseWhatsappNumber(<String, dynamic>{'whatsappNumber': null}),
        isNull,
      );
      expect(
        parseWhatsappNumber(<String, dynamic>{'whatsappNumber': ''}),
        isNull,
      );
      expect(parseWhatsappNumber('nope'), isNull);
      expect(
        whatsappUri('254700897007', text: 'Hi').toString(),
        'https://wa.me/254700897007?text=Hi',
      );
    });

    testWidgets('shown when a number is set', (WidgetTester tester) async {
      await tester.pumpWidget(_whatsapp(() async => '254700897007'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('whatsapp-button')), findsOneWidget);
    });

    testWidgets('hidden when the number is null', (WidgetTester tester) async {
      await tester.pumpWidget(_whatsapp(() async => null));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('whatsapp-button')), findsNothing);
    });

    testWidgets('hidden when the lookup fails', (WidgetTester tester) async {
      await tester.pumpWidget(
        _whatsapp(() async => throw Exception('endpoint missing')),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('whatsapp-button')), findsNothing);
    });
  });

  test('FAQ is one of the legal links', () {
    expect(LegalPage.faq.path, '/faq');
    expect(LegalPage.values, contains(LegalPage.faq));
  });
}
