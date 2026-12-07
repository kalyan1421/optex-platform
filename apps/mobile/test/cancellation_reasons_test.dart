import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/orders/domain/cancellation.dart';

void main() {
  group('customer cancellation reasons (SPEC-06 R8)', () {
    test('offers only customer codes, ending with other', () {
      final List<String> codes = customerCancellationReasons
          .map((CancellationReasonOption r) => r.code)
          .toList();
      expect(codes, contains('changed_mind'));
      expect(codes.last, 'other');
      expect(codes, isNot(contains('suspected_fraud')));
      expect(codes, isNot(contains('out_of_stock')));
      expect(codes, isNot(contains('payment_expired')));
      expect(codes.toSet().length, codes.length);
    });

    test('request body sends the code and trimmed text, omits blanks', () {
      expect(
        cancellationRequestBody(reason: '  too slow ', reasonCode: 'other'),
        <String, dynamic>{'reason': 'too slow', 'reasonCode': 'other'},
      );
      expect(
        cancellationRequestBody(reason: '   ', reasonCode: 'changed_mind'),
        <String, dynamic>{'reasonCode': 'changed_mind'},
      );
      expect(cancellationRequestBody(), <String, dynamic>{});
    });
  });
}
