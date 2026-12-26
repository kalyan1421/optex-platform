import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/clinical/data/scan_picker.dart';
import 'package:optex_mobile/features/clinical/domain/eye_record.dart';
import 'package:optex_mobile/features/clinical/domain/issued_prescription.dart';
import 'package:optex_mobile/features/clinical/domain/prescription.dart';
import 'package:optex_mobile/features/clinical/domain/scan_file.dart';
import 'package:optex_mobile/features/clinical/state/clinical_providers.dart';
import 'package:optex_mobile/features/clinical/state/eye_care_providers.dart';
import 'package:optex_mobile/features/clinical/state/issued_prescriptions_providers.dart';
import 'package:optex_mobile/features/clinical/state/prescriptions_providers.dart';
import 'package:optex_mobile/features/clinical/ui/prescription_upload_screen.dart';
import 'package:optex_mobile/features/clinical/ui/prescriptions_screen.dart';
import 'package:optex_mobile/features/clinical/ui/widgets/measurement_table.dart';

class _PdfPicker extends ScanPicker {
  @override
  Future<ScanPickResult> fromFiles() async => const ScanPickResult.picked(
    ScanFile(
      path: '/tmp/rx.pdf',
      bytes: 100,
      mime: ScanMime.pdf,
      fromCamera: false,
      fromFiles: true,
    ),
  );
}

/// S22: the prescription library, its source tags and the upload screen.
void main() {
  final IssuedPrescription issued = IssuedPrescription.fromJson(
    <String, dynamic>{
      'id': 'rx-1',
      'prescription_number': 'RX-261207-ABCDEF',
      'issued_by_name': 'Dr Wanjiru',
      'signed_at': '2026-12-07T07:00:00Z',
      'valid_until': '2028-12-07',
      'sphere_od': '-1.25',
      'sphere_os': -1.5,
      'cyl_od': '-0.50',
      'axis_od': 90,
      'add_od': '+2.00',
      'add_os': 2,
      'pd_od': '31.5',
      'pd_os': 32,
    },
  )!;
  final Prescription photo = Prescription.fromJson(<String, dynamic>{
    'id': 'p-1',
    'status': 'pending',
    'created_at': '2026-11-20T09:00:00Z',
    'file_url': 'cust/p-1.jpg',
  });
  final EyeRecord typed = EyeRecord.fromJson(<String, dynamic>{
    'id': 'e-1',
    'full_name': 'Achieng Otieno',
    'status': 'submitted',
    'created_at': '2026-10-02T09:00:00Z',
    'sphere_od': -0.75,
    'sphere_os': -1,
  });

  Future<void> pump(
    WidgetTester tester,
    Widget home, {
    List<IssuedPrescription> issuedRows = const <IssuedPrescription>[],
    List<Prescription> uploads = const <Prescription>[],
    List<EyeRecord> records = const <EyeRecord>[],
    ScanPicker? picker,
  }) async {
    tester.view.physicalSize = const Size(375, 812);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          issuedPrescriptionsProvider.overrideWithValue(AsyncData(issuedRows)),
          prescriptionsProvider.overrideWithValue(AsyncData(uploads)),
          eyeRecordsProvider.overrideWithValue(AsyncData(records)),
          if (picker != null) scanPickerProvider.overrideWithValue(picker),
        ],
        child: MaterialApp(
          builder: (BuildContext context, Widget? child) => MediaQuery(
            data: MediaQuery.of(context).copyWith(disableAnimations: true),
            child: child!,
          ),
          home: home,
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets('one library, newest first, each card tagged by source, '
      'no overflow at 375x812', (WidgetTester tester) async {
    await pump(
      tester,
      const PrescriptionsScreen(),
      issuedRows: <IssuedPrescription>[issued],
      uploads: <Prescription>[photo],
      records: <EyeRecord>[typed],
    );

    expect(find.text('My prescriptions'), findsOneWidget);
    // Filter pills plus the tag on each card.
    expect(find.text('Issued by Optex'), findsNWidgets(2));
    expect(find.text('RX-261207-ABCDEF'), findsOneWidget);
    // The compact grid shows ADD, so all five columns fit.
    expect(find.text('ADD'), findsOneWidget);
    expect(find.text('+2.00'), findsNWidgets(2));
    expect(find.text('Send a prescription'), findsOneWidget);
    expect(tester.takeException(), isNull);

    await tester.scrollUntilVisible(
      find.text('From your eye-health form'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Uploaded'), findsWidgets);
    expect(find.text('Typed in'), findsWidgets);
    expect(tester.takeException(), isNull);
  });

  testWidgets('the source filter narrows the list', (
    WidgetTester tester,
  ) async {
    await pump(
      tester,
      const PrescriptionsScreen(),
      issuedRows: <IssuedPrescription>[issued],
      uploads: <Prescription>[photo],
    );
    // The pills scroll sideways; the test font is wider than Montserrat.
    await tester.ensureVisible(find.text('Uploaded').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Uploaded').first);
    await tester.pumpAndSettle();
    expect(find.text('RX-261207-ABCDEF'), findsNothing);
    expect(find.text('View file'), findsOneWidget);
  });

  testWidgets('nothing on file shows the empty state', (
    WidgetTester tester,
  ) async {
    await pump(tester, const PrescriptionsScreen());
    expect(find.text('No prescriptions yet'), findsOneWidget);
    expect(find.text('Send a prescription'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('upload offers camera, photos and files as cards', (
    WidgetTester tester,
  ) async {
    await pump(tester, const PrescriptionUploadScreen());
    expect(find.text('Take a photo'), findsOneWidget);
    expect(find.text('From photos'), findsOneWidget);
    expect(find.text('From files'), findsOneWidget);
    expect(find.text('Good light'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('typed numbers are checked, and are still there after a retake', (
    WidgetTester tester,
  ) async {
    await pump(tester, const PrescriptionUploadScreen(), picker: _PdfPicker());
    await tester.tap(find.text('From files'));
    await tester.pumpAndSettle();
    final Finder title = find.text('Type the numbers too (optional)');
    await tester.scrollUntilVisible(
      title,
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.tap(title);
    await tester.pumpAndSettle();

    final Finder sphere = find.widgetWithText(TextField, 'SPH').first;
    await tester.enterText(sphere, '125');
    await tester.pumpAndSettle();
    expect(find.text('-30 to 30'), findsOneWidget);

    final ProviderContainer c = ProviderScope.containerOf(
      tester.element(find.byType(PrescriptionUploadScreen)),
    );
    final PrescriptionUploadController upload = c.read(
      prescriptionUploadControllerProvider.notifier,
    );
    expect(await upload.upload(), isFalse);
    expect(
      c.read(prescriptionUploadControllerProvider).error,
      contains('does not look right'),
    );

    await tester.enterText(sphere, '-1,25');
    await tester.pumpAndSettle();
    expect(find.text('-30 to 30'), findsNothing);
    expect(c.read(prescriptionUploadControllerProvider).error, isNull);

    // The numbers go with the new photo, so they must be on screen with it.
    await upload.retake();
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      sphere,
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(tester.widget<TextField>(sphere).controller!.text, '-1,25');
  });

  testWidgets('MeasurementTable drops columns that are blank for both eyes', (
    WidgetTester tester,
  ) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: MeasurementTable(
            columns: <String>['SPH', 'CYL', 'AXIS', 'ADD', 'PD'],
            rightEye: <String>['-1.25', '—', '—', '—', '31.5'],
            leftEye: <String>['-1.50', '—', '—', '—', '32.0'],
          ),
        ),
      ),
    );
    expect(find.text('SPH'), findsOneWidget);
    expect(find.text('PD'), findsOneWidget);
    expect(find.text('CYL'), findsNothing);
    expect(find.text('ADD'), findsNothing);
  });
}
