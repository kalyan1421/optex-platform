import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/clinical/domain/booking_options.dart';
import 'package:optex_mobile/features/clinical/domain/issued_prescription.dart';

/// R5 follow-ups: consultation types, optometrist choice, health-data consent
/// and the optometrist's registration number on issued prescriptions.
void main() {
  group('ConsultationTypeOption.fromJson', () {
    test('parses numeric strings and hides a zero fee', () {
      final ConsultationTypeOption t = ConsultationTypeOption.fromJson(
        <String, dynamic>{
          'id': 'ct-1',
          'name': 'Eye test',
          'duration_minutes': '30',
          'fee_kes': '0',
          'active': true,
        },
      )!;
      expect(t.durationMinutes, 30);
      expect(t.showFee, isFalse);
    });

    test('shows a positive fee', () {
      final ConsultationTypeOption t = ConsultationTypeOption.fromJson(
        <String, dynamic>{
          'id': 'ct-2',
          'name': 'Contact lens fitting',
          'duration_minutes': 45,
          'fee_kes': 1500,
        },
      )!;
      expect(t.feeKes, 1500);
      expect(t.showFee, isTrue);
    });

    test('drops inactive and incomplete rows', () {
      expect(
        ConsultationTypeOption.fromJson(<String, dynamic>{
          'id': 'x',
          'name': 'Old',
          'active': false,
        }),
        isNull,
      );
      expect(
        ConsultationTypeOption.fromJson(<String, dynamic>{'id': 'x'}),
        isNull,
      );
    });
  });

  test('OptometristOption needs an id and a name', () {
    expect(
      OptometristOption.fromJson(<String, dynamic>{'id': 'o', 'name': 'Dr A'})
          ?.name,
      'Dr A',
    );
    expect(OptometristOption.fromJson(<String, dynamic>{'id': 'o'}), isNull);
  });

  test('HealthConsent parses status and defaults labels', () {
    final HealthConsent c = HealthConsent.fromJson(<String, dynamic>{
      'type': 'health_data',
      'version': '2026-12-07',
      'title': 'Your eye-health information',
      'body': <String>['One.', '', 'Two.'],
      'accepted': false,
      'acceptedAt': null,
    })!;
    expect(c.version, '2026-12-07');
    expect(c.body, <String>['One.', 'Two.']);
    expect(c.acceptLabel, 'I agree');
    expect(c.accepted, isFalse);
    expect(HealthConsent.fromJson(<String, dynamic>{}), isNull);
  });

  group('IssuedPrescription registration number', () {
    Map<String, dynamic> row(Object? reg) => <String, dynamic>{
      'id': 'rx-1',
      'prescription_number': 'RX-1',
      'issued_by_name': 'Dr W',
      'issued_by_registration': reg,
      'signed_at': '2026-12-07T07:00:00Z',
      'valid_until': '2028-12-07',
    };

    test('is parsed when present', () {
      expect(
        IssuedPrescription.fromJson(row('OCB/123'))!.issuedByRegistration,
        'OCB/123',
      );
    });

    test('is null when not recorded', () {
      expect(
        IssuedPrescription.fromJson(row(null))!.issuedByRegistration,
        isNull,
      );
      expect(
        IssuedPrescription.fromJson(row('  '))!.issuedByRegistration,
        isNull,
      );
    });
  });
}
