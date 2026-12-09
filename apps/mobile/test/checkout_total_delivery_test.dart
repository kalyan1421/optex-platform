import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/commerce/domain/cart.dart';
import 'package:optex_mobile/features/commerce/domain/money_row.dart';

/// The checkout summary includes delivery, so the total a customer sees before
/// tapping Place order is the total the order is created at. Found on the
/// simulator: a zone order showed KSh 4,060 and was created at KSh 4,710.

Cart _cart() => Cart.fromJson(<String, dynamic>{
  'cartId': 'c',
  'itemCount': 1,
  'subtotalKes': 3500,
  'discountKes': 0,
  'vatKes': 560,
  'totalKes': 4060,
});

void main() {
  test('adds the delivery fee as a row and into the total', () {
    final List<MoneyRow> rows = _cart().checkoutRows(deliveryFeeKes: 650);
    expect(rows.map((MoneyRow r) => r.label), <String>[
      'Subtotal',
      'VAT (16%)',
      'Delivery',
      'Total',
    ]);
    expect(rows[2].amountKes, 650);
    expect(rows.last.amountKes, 4710);
    expect(rows.last.emphasis, MoneyRowEmphasis.total);
  });

  test('free delivery and collection add nothing and say Free', () {
    final List<MoneyRow> rows = _cart().checkoutRows(deliveryFeeKes: 0);
    expect(rows[2].note, 'Free');
    expect(rows.last.amountKes, 4060);
    expect(rows.last.label, 'Total');
  });

  test('an unpriced station choice labels the total as before delivery', () {
    final List<MoneyRow> rows = _cart().checkoutRows(deliveryFeeKes: null);
    expect(rows[2].note, contains('Choose a station'));
    expect(rows.last.label, 'Total before delivery');
    expect(rows.last.amountKes, 4060);
  });

  test('the cart screen keeps its delivery-free breakdown', () {
    expect(_cart().summaryRows.map((MoneyRow r) => r.label), <String>[
      'Subtotal',
      'VAT (16%)',
      'Total',
    ]);
  });
}
