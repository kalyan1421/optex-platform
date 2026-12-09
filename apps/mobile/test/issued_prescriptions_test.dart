import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/router/routes.dart';
import 'package:optex_mobile/features/clinical/data/issued_prescriptions_repository.dart';
import 'package:optex_mobile/features/clinical/domain/issued_prescription.dart';
import 'package:optex_mobile/features/clinical/state/issued_prescriptions_providers.dart';
import 'package:optex_mobile/features/clinical/ui/issued_prescriptions_screen.dart';

/// CR-01 R5: the customer's issued e-prescriptions.
Map<String, dynamic> _row({
  String id = 'rx-1',
  String validUntil = '2028-12-07',
  String? supersededAt,
}) => <String, dynamic>{
  'id': id,
  'prescription_number': 'RX-261207-ABCDEF',
  'issued_by_name': 'Dr Wanjiru',
  'signed_at': '2026-12-07T07:00:00Z',
  'valid_until': validUntil,
  // numeric columns can arrive as strings from PostgREST
  'sphere_od': '-1.25',
  'sphere_os': -1.5,
  'cyl_od': '-0.50',
  'axis_od': 90,
  'add_od': null,
  'pd_od': '31.5',
  'pd_os': 32,
  'pd': 63.5,
  'va_od': '6/6',
  'superseded_at': supersededAt,
  'branch': <String, dynamic>{
    'name': 'Westlands',
    'address': null,
    'phone': null,
  },
};

/// Reduced motion, so the looping empty-state art lets pumpAndSettle settle.
Widget _app(Widget home) => MaterialApp(
  builder: (BuildContext context, Widget? child) => MediaQuery(
    data: MediaQuery.of(context).copyWith(disableAnimations: true),
    child: child!,
  ),
  home: home,
);

class _FakeRepo extends Fake implements IssuedPrescriptionsRepository {
  _FakeRepo(this.rows);
  final List<IssuedPrescription> rows;
  @override
  Future<List<IssuedPrescription>> list() async => rows;
}

void main() {
  group('IssuedPrescription.fromJson', () {
    test('parses string and number numerics alike', () {
      final IssuedPrescription rx = IssuedPrescription.fromJson(_row())!;
      expect(rx.number, 'RX-261207-ABCDEF');
      expect(rx.sphereOd, -1.25);
      expect(rx.sphereOs, -1.5);
      expect(rx.cylOd, -0.5);
      expect(rx.axisOd, 90);
      expect(rx.pdOd, 31.5);
      expect(rx.pdOs, 32);
      expect(rx.addOd, isNull);
      expect(rx.branch?.name, 'Westlands');
      expect(rx.isSuperseded, isFalse);
    });

    test('drops a row missing what makes it a prescription', () {
      final Map<String, dynamic> bad = _row()..remove('prescription_number');
      expect(IssuedPrescription.fromJson(bad), isNull);
    });

    test('expiry uses the Nairobi calendar date', () {
      final IssuedPrescription rx = IssuedPrescription.fromJson(
        _row(validUntil: '2026-12-07'),
      )!;
      // 20:59 UTC on the 7th is 23:59 in Nairobi: still valid.
      expect(rx.isExpiredAt(DateTime.utc(2026, 12, 7, 20, 59)), isFalse);
      // 21:00 UTC is midnight on the 8th in Nairobi: expired.
      expect(rx.isExpiredAt(DateTime.utc(2026, 12, 7, 21)), isTrue);
    });

    test('a superseded prescription is not usable for lenses', () {
      final IssuedPrescription rx = IssuedPrescription.fromJson(
        _row(supersededAt: '2026-12-08T10:00:00Z'),
      )!;
      expect(rx.isUsableAt(DateTime.utc(2026, 12, 9)), isFalse);
    });
  });

  test('routes are under the protected /prescriptions prefix', () {
    expect(Routes.issuedPrescriptions.startsWith('/prescriptions'), isTrue);
    expect(Routes.issuedPrescriptionOf('abc'), '/prescriptions/issued/abc');
  });

  testWidgets('list screen shows each prescription with its status', (
    WidgetTester tester,
  ) async {
    final List<IssuedPrescription> rows = <IssuedPrescription>[
      IssuedPrescription.fromJson(_row())!,
      IssuedPrescription.fromJson(
        _row(id: 'rx-0', supersededAt: '2026-12-08T10:00:00Z'),
      )!,
    ];
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          issuedPrescriptionsRepositoryProvider.overrideWithValue(
            _FakeRepo(rows),
          ),
        ],
        child: _app(const IssuedPrescriptionsScreen()),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('RX-261207-ABCDEF'), findsNWidgets(2));
    expect(find.text('Superseded'), findsOneWidget);
    expect(find.textContaining('Dr Wanjiru'), findsNWidgets(2));
  });

  testWidgets('empty state offers to book an eye test', (
    WidgetTester tester,
  ) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          issuedPrescriptionsRepositoryProvider.overrideWithValue(
            _FakeRepo(const <IssuedPrescription>[]),
          ),
        ],
        child: _app(const IssuedPrescriptionsScreen()),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('No prescriptions yet'), findsOneWidget);
    expect(find.text('Book an eye test'), findsOneWidget);
  });
}
