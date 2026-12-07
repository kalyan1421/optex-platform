import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/orders/domain/reorder.dart';

void main() {
  group('ReorderResult', () {
    test('parses the API shape and summarises a clean reorder', () {
      final ReorderResult r = ReorderResult.fromJson(<String, dynamic>{
        'added': 2,
        'unavailable': <dynamic>[],
        'cart': <String, dynamic>{},
      });
      expect(r.added, 2);
      expect(r.summary, '2 items added to your cart.');
    });

    test('names every line that could not be fully added', () {
      final ReorderResult r = ReorderResult.fromJson(<String, dynamic>{
        'added': 1,
        'unavailable': <dynamic>[
          <String, dynamic>{
            'productId': 'a',
            'name': 'Aviator',
            'reason': 'limited_stock',
            'requested': 3,
            'added': 1,
          },
          <String, dynamic>{
            'productId': 'b',
            'name': 'Round',
            'reason': 'out_of_stock',
            'requested': 1,
            'added': 0,
          },
          <String, dynamic>{
            'productId': 'c',
            'name': 'Cat-eye',
            'reason': 'discontinued',
            'requested': 1,
            'added': 0,
          },
        ],
      });
      expect(
        r.summary,
        '1 item added to your cart. Not added: Aviator (only 1 of 3 in stock), '
        'Round (out of stock), Cat-eye (no longer available).',
      );
    });

    test('says so when nothing could be added', () {
      final ReorderResult r = ReorderResult.fromJson(<String, dynamic>{
        'added': 0,
        'unavailable': <dynamic>[
          <String, dynamic>{'name': 'Round', 'reason': 'out_of_stock'},
        ],
      });
      expect(r.summary, startsWith('Nothing from this order could be added'));
    });
  });
}
