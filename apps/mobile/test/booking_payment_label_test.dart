import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/clinical/domain/booking_options.dart';

void main() {
  // The eye test is not free: it is paid at the branch (owner, 2026-12-10).
  test('no fee set yet: says where it is paid, never "free"', () {
    final ConsultationTypeOption type = ConsultationTypeOption.fromJson(
      <String, dynamic>{'id': 't1', 'name': 'Eye test', 'fee_kes': 0},
    )!;
    expect(type.showFee, isFalse);
    expect(type.paymentLabel, 'Paid at the branch');
    expect(type.paymentLabel.toLowerCase(), isNot(contains('free')));
  });

  test('a fee set in admin is shown with where it is paid', () {
    final ConsultationTypeOption type = ConsultationTypeOption.fromJson(
      <String, dynamic>{'id': 't1', 'name': 'Eye test', 'fee_kes': 1500},
    )!;
    expect(type.paymentLabel, contains('1,500'));
    expect(type.paymentLabel, endsWith('paid at the branch'));
  });
}
