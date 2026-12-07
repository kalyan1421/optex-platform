import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/catalog/domain/lens_option.dart';
import 'package:optex_mobile/features/commerce/domain/cart.dart';
import 'package:optex_mobile/features/commerce/domain/lens_summary.dart';

LensOption _opt(
  String id,
  String code,
  String kind,
  num price, {
  bool rx = false,
}) => LensOption(
  id: id,
  code: code,
  kind: kind,
  name: code,
  priceKes: price,
  requiresPrescription: rx,
);

void main() {
  final LensOption frameOnly = _opt('v0', 'frame_only', 'vision', 0);
  final LensOption single = _opt(
    'v1',
    'single_vision',
    'vision',
    2500,
    rx: true,
  );
  final LensOption antiGlare = _opt('c1', 'anti_glare', 'coating', 1000);
  final LensOption blue = _opt('c2', 'blue_light', 'coating', 1500);

  group('LensChoice', () {
    test('prices vision + coatings for display', () {
      final LensChoice c = LensChoice(
        vision: single,
        coatings: <LensOption>[antiGlare, blue],
        prescriptionLater: true,
      );
      expect(c.lensPriceKes, 5000);
      expect(c.isComplete, isTrue);
    });

    test('sends ids only, never prices', () {
      final Map<String, dynamic> json = LensChoice(
        vision: single,
        coatings: <LensOption>[antiGlare],
        prescriptionId: 'rx1',
      ).toJson();
      expect(json, <String, dynamic>{
        'visionId': 'v1',
        'coatingIds': <String>['c1'],
        'prescriptionId': 'rx1',
      });
      expect(json.toString().contains('price'), isFalse);
    });

    test('frame only drops coatings and needs no prescription', () {
      final Map<String, dynamic> json = LensChoice(
        vision: frameOnly,
        coatings: <LensOption>[antiGlare],
      ).toJson();
      expect(json, <String, dynamic>{
        'visionId': 'v0',
        'coatingIds': <String>[],
      });
    });

    test('prescription lenses are incomplete without a decision', () {
      expect(LensChoice(vision: single).isComplete, isFalse);
    });
  });

  group('Cart parsing', () {
    test('reads lens lines and the delivery quote', () {
      final Cart cart = Cart.fromJson(<String, dynamic>{
        'cartId': 'c',
        'itemCount': 1,
        'subtotalKes': 6000,
        'lensesKes': 2500,
        'discountKes': 0,
        'vatKes': 960,
        'totalKes': 6960,
        'delivery': <String, dynamic>{
          'deliveryFeeKes': 300,
          'flatFeeKes': 300,
          'freeOverKes': 8000,
          'freeDelivery': false,
          'remainingForFreeKes': 2000,
          'pickupInStore': true,
          'nairobiSameDay': true,
        },
        'items': <dynamic>[
          <String, dynamic>{
            'id': 'l1',
            'productId': 'p1',
            'quantity': 1,
            'unitPriceKes': 6000,
            'lineTotalKes': 6000,
            'lensOption': null,
            'lens': <String, dynamic>{
              'vision': <String, dynamic>{
                'id': 'v1',
                'code': 'single_vision',
                'name': 'Single vision',
                'priceKes': 2500,
              },
              'coatings': <dynamic>[],
              'requiresPrescription': true,
              'prescriptionId': null,
              'prescriptionLater': true,
              'lensPriceKes': 2500,
            },
            'product': <String, dynamic>{
              'id': 'p1',
              'slug': 's',
              'name': 'Frame',
              'priceKes': 3500,
            },
          },
        ],
      });
      final CartLine line = cart.lines.single;
      expect(line.unitPriceKes, 6000);
      expect(line.lens?.visionName, 'Single vision');
      expect(
        line.lens?.prescriptionNote,
        "You'll send your prescription later",
      );
      expect(cart.lensesKes, 2500);
      expect(cart.delivery?.deliveryFeeKes, 300);
      expect(cart.delivery?.progress, closeTo(0.75, 1e-9));
      expect(
        cart.delivery?.progressMessage,
        contains('more for free delivery'),
      );
    });

    test('tolerates an API without lenses or delivery', () {
      final Cart cart = Cart.fromJson(<String, dynamic>{'items': <dynamic>[]});
      expect(cart.delivery, isNull);
      expect(cart.lensesKes, 0);
      expect(LensSummary.fromJson(null), isNull);
      expect(DeliveryQuote.fromJson('x'), isNull);
    });
  });
}
