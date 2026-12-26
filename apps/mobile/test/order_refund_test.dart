import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/commerce/domain/order.dart' as commerce;
import 'package:optex_mobile/features/orders/domain/order.dart';

void main() {
  group('Refunds (wave 4)', () {
    test('summary parses refundedKes and flags a refund', () {
      final OrderSummary o = OrderSummary.fromJson(<String, dynamic>{
        'id': 'o1',
        'orderNumber': 'OPT-1',
        'status': 'delivered',
        'paymentStatus': 'partially_refunded',
        'totalKes': 5000,
        'refundedKes': 1200.5,
      });
      expect(o.refundedKes, 1200.5);
      expect(o.hasRefund, isTrue);
    });

    test('older servers without refundedKes mean no refund', () {
      final OrderDetail o = OrderDetail.fromJson(<String, dynamic>{
        'id': 'o2',
        'orderNumber': 'OPT-2',
        'status': 'delivered',
        'paymentStatus': 'paid',
        'totalKes': 5000,
      });
      expect(o.refundedKes, 0);
      expect(o.hasRefund, isFalse);
    });

    test('a partly refunded order still counts as paid at checkout', () {
      final commerce.Order o = commerce.Order.fromJson(<String, dynamic>{
        'id': 'o3',
        'orderNumber': 'OPT-3',
        'status': 'processing',
        'paymentStatus': 'partially_refunded',
        'totalKes': 5000,
      });
      expect(o.isPaid, isTrue);
      expect(o.awaitsPayment, isFalse);
    });

    test('a refunded cash order no longer asks for cash', () {
      for (final (String paid, bool owes) in <(String, bool)>[
        ('pending', true),
        ('paid', false),
        ('refunded', false),
        ('partially_refunded', false),
      ]) {
        final Map<String, dynamic> json = <String, dynamic>{
          'id': 'o4',
          'orderNumber': 'OPT-4',
          'status': 'processing',
          'paymentStatus': paid,
          'paymentMethod': 'cod',
          'totalKes': 5000,
        };
        expect(OrderSummary.fromJson(json).owesCash, owes, reason: paid);
        expect(commerce.Order.fromJson(json).owesCash, owes, reason: paid);
      }
    });
  });
}
