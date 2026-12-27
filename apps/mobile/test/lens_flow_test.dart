import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:optex_mobile/core/router/routes.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/catalog/data/lens_power_repository.dart';
import 'package:optex_mobile/features/catalog/data/manual_power.dart';
import 'package:optex_mobile/features/catalog/domain/lens_option.dart';
import 'package:optex_mobile/features/catalog/domain/product.dart';
import 'package:optex_mobile/features/catalog/state/lens_providers.dart';
import 'package:optex_mobile/features/catalog/ui/lens_flow/lens_flow.dart';
import 'package:optex_mobile/features/clinical/data/health_consent_repository.dart';
import 'package:optex_mobile/features/clinical/domain/booking_options.dart';
import 'package:optex_mobile/features/clinical/state/booking_options_providers.dart';

/// The three-step lens flow (S10–S14, S13a) behind `showLensFlow`.

LensOption _opt(
  String id,
  String code,
  String kind,
  num price, {
  bool rx = false,
  String? description,
}) => LensOption(
  id: id,
  code: code,
  kind: kind,
  name: switch (code) {
    'frame_only' => 'Frame only',
    'single_vision' => 'Single vision',
    'progressive' => 'Progressive',
    'anti_glare' => 'Anti-glare',
    'blue_light' => 'Blue-light filter',
    _ => code,
  },
  description: description,
  priceKes: price,
  requiresPrescription: rx,
);

final LensOption frameOnly = _opt(
  'v0',
  'frame_only',
  'vision',
  0,
  description: 'Just the frame with demo lenses.',
);
final LensOption single = _opt(
  'v1',
  'single_vision',
  'vision',
  2500,
  rx: true,
  description: 'One prescription across the whole lens.',
);
final LensOption progressive = _opt(
  'v2',
  'progressive',
  'vision',
  8500,
  rx: true,
  description: 'Seamless distance, intermediate and reading zones.',
);
final LensOption antiGlare = _opt(
  'c1',
  'anti_glare',
  'coating',
  1000,
  description: 'Cuts reflections from screens. Easier night driving.',
);
final LensOption blue = _opt(
  'c2',
  'blue_light',
  'coating',
  1500,
  description: 'Filters part of the blue light from phones.',
);
final List<LensOption> allOptions = <LensOption>[
  frameOnly,
  single,
  progressive,
  antiGlare,
  blue,
];

final Product frame = Product.fromJson(<String, dynamic>{
  'id': 'p1',
  'sku': 'SKU-1',
  'slug': 'nairobi-round',
  'name': 'Nairobi Round',
  'price_kes': 3500,
  'images': <String>[],
});

final SavedPrescriptionRef typed = SavedPrescriptionRef(
  id: 'rx-typed',
  createdAt: DateTime.utc(2026, 11, 2),
  source: PrescriptionSource.manual,
  right: const EyePower(sphere: -1.25, cylinder: -0.5, axis: 90),
  left: const EyePower(sphere: -1.5),
  pd: 62,
  inReview: true,
);

class _FakeRepo extends Fake implements LensPowerRepository {
  _FakeRepo(this.rows);

  List<SavedPrescriptionRef> rows;
  ManualPowerInput? savedInput;

  @override
  Future<List<SavedPrescriptionRef>> savedPrescriptions() async => rows;

  @override
  Future<SavedPrescriptionRef> saveManual(ManualPowerInput input) async {
    savedInput = input;
    final SavedPrescriptionRef row = SavedPrescriptionRef(
      id: 'rx-new',
      createdAt: DateTime.utc(2026, 12, 9),
      source: PrescriptionSource.manual,
      right: EyePower(sphere: input.sphereRight),
      left: EyePower(sphere: input.sphereLeft),
      inReview: true,
    );
    rows = <SavedPrescriptionRef>[row, ...rows];
    return row;
  }
}

/// The health-data consent; already given unless a test says otherwise.
class _FakeConsent extends Fake implements HealthConsentRepository {
  _FakeConsent({this.accepted = true});

  bool accepted;

  @override
  Future<HealthConsent?> status() async => HealthConsent(
    version: 'v1',
    title: 'Your eye-health information',
    body: const <String>['We store your prescription.'],
    acceptLabel: 'I agree',
    accepted: accepted,
  );

  @override
  Future<void> accept(String version) async => accepted = true;
}

/// Holds what `showLensFlow` resolved to.
class _Outcome {
  bool resolved = false;
  LensChoice? choice;
}

Future<_Outcome> _open(
  WidgetTester tester, {
  List<LensOption>? options,
  _FakeRepo? repo,
  _FakeConsent? consent,
  bool signedIn = true,
  LensChoice? initial,
  bool reduceMotion = false,
  String? chosenPrescription,
}) async {
  // A small phone, so anything that does not fit shows up as an overflow.
  tester.view.physicalSize = const Size(375, 812);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);

  final _Outcome outcome = _Outcome();
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        lensOptionsProvider.overrideWith(
          (Ref ref) async => options ?? allOptions,
        ),
        lensSignedInProvider.overrideWithValue(signedIn),
        healthConsentRepositoryProvider.overrideWithValue(
          consent ?? _FakeConsent(),
        ),
        lensPowerRepositoryProvider.overrideWithValue(
          repo ?? _FakeRepo(<SavedPrescriptionRef>[typed]),
        ),
      ],
      child: MaterialApp(
        theme: AppTheme.light,
        // Empty states float forever unless motion is reduced, so tests that
        // reach one hold still (which also covers the reduced-motion path).
        builder: (BuildContext context, Widget? child) => MediaQuery(
          data: MediaQuery.of(context)
              .copyWith(disableAnimations: reduceMotion),
          child: child!,
        ),
        home: Builder(
          builder: (BuildContext context) => Scaffold(
            body: Center(
              child: FilledButton(
                onPressed: () async {
                  outcome.choice = await showLensFlow(
                    context,
                    product: frame,
                    initial: initial,
                  );
                  outcome.resolved = true;
                },
                child: const Text('Select lenses'),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  if (chosenPrescription != null) {
    ProviderScope.containerOf(tester.element(find.text('Select lenses')))
        .read(chosenPrescriptionProvider.notifier)
        .choose(chosenPrescription);
  }
  await tester.tap(find.text('Select lenses'));
  await tester.pumpAndSettle();
  return outcome;
}

void main() {
  group('SavedPrescriptionRef', () {
    test('reads power values and source from GET /prescriptions', () {
      final SavedPrescriptionRef rx = SavedPrescriptionRef.fromJson(
        <String, dynamic>{
          'id': 'a',
          'created_at': '2026-12-01T08:00:00Z',
          'source': 'manual',
          'status': 'pending',
          // numeric columns can arrive as strings
          'sphere_od': '-1.25',
          'sphere_os': -1.5,
          'cyl_od': '-0.50',
          'axis_od': 90,
          'add_od': '1.50',
          'pd_od': '31.5',
          'pd_os': 32,
          'pd': null,
          'file_url': null,
        },
      );
      expect(rx.source, PrescriptionSource.manual);
      expect(rx.inReview, isTrue);
      expect(rx.right.sphere, -1.25);
      expect(rx.right.cylinder, -0.5);
      expect(rx.right.axis, 90);
      expect(rx.right.add, 1.5);
      expect(rx.left.pd, 32);
      expect(rx.hasAdd, isTrue);
      expect(rx.hasPdPerEye, isTrue);
      expect(rx.hasValues, isTrue);
    });

    test('an upload without values yet has none', () {
      final SavedPrescriptionRef rx = SavedPrescriptionRef.fromJson(
        <String, dynamic>{'id': 'b', 'file_url': 'c/1-rx.pdf'},
      );
      expect(rx.source, PrescriptionSource.upload);
      expect(rx.hasValues, isFalse);
    });

    test('leaves out issued prescriptions that were replaced or expired', () {
      final DateTime now = DateTime.utc(2026, 12, 9, 12);
      Map<String, dynamic> issued({String? superseded, String until = ''}) =>
          <String, dynamic>{
            'id': 'i',
            'prescription_number': 'RX-1',
            'issued_by_name': 'Dr Achieng',
            'signed_at': '2026-12-01T07:00:00Z',
            'valid_until': until,
            'superseded_at': superseded,
            'sphere_od': -2,
          };
      final SavedPrescriptionRef? ok = SavedPrescriptionRef.fromIssuedJson(
        issued(until: '2028-12-01'),
        now: now,
      );
      expect(ok?.source, PrescriptionSource.consultation);
      expect(ok?.reference, 'RX-1 · Dr Achieng');
      expect(
        SavedPrescriptionRef.fromIssuedJson(
          issued(until: '2028-12-01', superseded: '2026-12-05T00:00:00Z'),
          now: now,
        ),
        isNull,
      );
      expect(
        SavedPrescriptionRef.fromIssuedJson(
          issued(until: '2026-12-08'),
          now: now,
        ),
        isNull,
      );
    });
  });

  group('LensChoice', () {
    test('carries the saved prescription but still sends only its id', () {
      final LensChoice c = LensChoice(vision: single)
          .copyWith(prescription: typed, prescriptionLater: false);
      expect(c.prescriptionId, 'rx-typed');
      expect(c.prescription, same(typed));
      expect(c.toJson(), <String, dynamic>{
        'visionId': 'v1',
        'coatingIds': <String>[],
        'prescriptionId': 'rx-typed',
      });
    });

    test('clearing the prescription drops the reference too', () {
      final LensChoice c = LensChoice(
        vision: single,
        prescription: typed,
        prescriptionId: typed.id,
      ).copyWith(clearPrescription: true, prescriptionLater: true);
      expect(c.prescriptionId, isNull);
      expect(c.prescription, isNull);
      expect(c.isComplete, isTrue);
    });

    test('description points split per sentence, never invented', () {
      expect(antiGlare.descriptionPoints, <String>[
        'Cuts reflections from screens.',
        'Easier night driving.',
      ]);
      expect(frameOnly.copyWithNoDescription.descriptionPoints, isEmpty);
    });
  });

  group('ManualPowerInput', () {
    test('mirrors the API rules', () {
      expect(const ManualPowerInput().problems(), isNotEmpty);
      expect(
        const ManualPowerInput(sphereRight: 0, sphereLeft: -1).problems(),
        isEmpty,
      );
      expect(
        const ManualPowerInput(
          sphereRight: 0,
          sphereLeft: 0,
          cylRight: -0.75,
        ).problems().single,
        contains('right eye'),
      );
      expect(
        const ManualPowerInput(
          sphereRight: 0,
          sphereLeft: 0,
          pd: 62,
          pdLeft: 31,
        ).problems(),
        hasLength(1),
      );
      expect(
        const ManualPowerInput(
          sphereRight: 0,
          sphereLeft: 0,
          pdRight: 31,
        ).problems(),
        hasLength(1),
      );
    });

    test('sends snake_case fields and drops an axis without a cylinder', () {
      expect(
        const ManualPowerInput(
          sphereRight: -1.25,
          sphereLeft: -1.5,
          cylRight: -0.5,
          axisRight: 90,
          axisLeft: 45,
          addRight: 1.5,
          pd: 62,
        ).toJson(),
        <String, dynamic>{
          'sphere_od': -1.25,
          'sphere_os': -1.5,
          'cyl_od': -0.5,
          'axis_od': 90,
          'add_od': 1.5,
          'pd': 62,
        },
      );
    });

    test('scales step evenly and format like a prescription', () {
      expect(PowerScale.spheres.first, -20);
      expect(PowerScale.spheres.last, 20);
      expect(PowerScale.spheres, hasLength(161));
      expect(PowerScale.cylinders, isNot(contains(0)));
      expect(PowerScale.pds.first, 50);
      expect(PowerScale.pdsPerEye.last, 40);
      expect(formatPower(-1.25), '−1.25');
      expect(formatPower(2), '+2.00');
      expect(formatPower(0), '0.00');
      expect(formatPd(31.5), '31.5');
      expect(formatPd(62), '62');
    });
  });

  group('lens flow', () {
    testWidgets('frame only resolves at once, without coatings', (
      WidgetTester tester,
    ) async {
      final _Outcome outcome = await _open(tester);
      expect(find.text('What are your glasses for?'), findsOneWidget);
      expect(find.text('Single vision'), findsOneWidget);
      expect(find.text('Progressive'), findsOneWidget);

      await tester.tap(find.text('Frame only'));
      await tester.pumpAndSettle();

      expect(outcome.resolved, isTrue);
      expect(outcome.choice?.vision.id, 'v0');
      expect(outcome.choice?.toJson()['coatingIds'], isEmpty);
    });

    testWidgets('lens, coatings, then send it later', (
      WidgetTester tester,
    ) async {
      final _Outcome outcome = await _open(tester);

      await tester.tap(find.text('Single vision'));
      await tester.pumpAndSettle();
      expect(find.text('Add to your lenses'), findsOneWidget);
      expect(find.text('Easier night driving.'), findsOneWidget);
      // Frame 3,500 + lenses 2,500 before any coating.
      expect(find.text('KSh 6,000'), findsOneWidget);

      await tester.tap(find.text('Anti-glare'));
      await tester.pumpAndSettle();
      expect(find.text('KSh 7,000'), findsOneWidget);

      await tester.tap(find.text('Continue to your power'));
      await tester.pumpAndSettle();
      expect(find.text('Add your power'), findsOneWidget);
      expect(find.text('Choose an option above'), findsOneWidget);

      await tester.tap(find.text('Send it after you order'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();

      final LensChoice choice = outcome.choice!;
      expect(choice.vision.id, 'v1');
      expect(choice.coatings.map((LensOption c) => c.id), <String>['c1']);
      expect(choice.prescriptionLater, isTrue);
      expect(choice.toJson(), <String, dynamic>{
        'visionId': 'v1',
        'coatingIds': <String>['c1'],
        'prescriptionLater': true,
      });
    });

    testWidgets('a saved prescription shows its numbers and is attached', (
      WidgetTester tester,
    ) async {
      final _Outcome outcome = await _open(tester);
      await tester.tap(find.text('Single vision'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Continue to your power'));
      await tester.pumpAndSettle();

      expect(find.text('Typed in by you'), findsOneWidget);
      expect(find.text('Being checked'), findsOneWidget);
      expect(find.text('−1.25'), findsOneWidget);
      expect(find.text('90°'), findsOneWidget);
      expect(find.text('PD 62 mm'), findsOneWidget);

      await tester.ensureVisible(find.text('Typed in by you'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Typed in by you'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();

      expect(outcome.choice?.prescriptionId, 'rx-typed');
      expect(outcome.choice?.prescription?.right.axis, 90);
      expect(outcome.choice?.prescriptionLater, isFalse);
    });

    testWidgets('a photo sent from here is picked once it is in the list', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(375, 812);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final _FakeRepo repo = _FakeRepo(<SavedPrescriptionRef>[typed]);
      LensChoice? choice;
      final GoRouter router = GoRouter(
        routes: <RouteBase>[
          GoRoute(
            path: '/',
            builder: (BuildContext context, _) => Scaffold(
              body: FilledButton(
                onPressed: () async =>
                    choice = await showLensFlow(context, product: frame),
                child: const Text('Select lenses'),
              ),
            ),
          ),
          GoRoute(
            path: Routes.prescriptionUpload,
            builder: (BuildContext context, _) => Scaffold(
              body: FilledButton(
                onPressed: () => context.pop(),
                child: const Text('Photo sent'),
              ),
            ),
          ),
        ],
      );
      addTearDown(router.dispose);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            lensOptionsProvider.overrideWith((Ref ref) async => allOptions),
            lensSignedInProvider.overrideWithValue(true),
            lensPowerRepositoryProvider.overrideWithValue(repo),
          ],
          child: MaterialApp.router(
            theme: AppTheme.light,
            routerConfig: router,
          ),
        ),
      );
      Future<void> press(String text) async {
        final Finder target = find.text(text);
        await tester.ensureVisible(target);
        await tester.pumpAndSettle();
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      await tester.pumpAndSettle();
      await press('Select lenses');
      await press('Single vision');
      await press('Continue to your power');
      await tester.dragUntilVisible(
        find.text('Upload a photo'),
        find.byType(ListView).last,
        const Offset(0, -200),
      );
      await press('Upload a photo');
      repo.rows = <SavedPrescriptionRef>[
        SavedPrescriptionRef(
          id: 'rx-photo',
          createdAt: DateTime.utc(2026, 12, 25),
          source: PrescriptionSource.upload,
          inReview: true,
        ),
        typed,
      ];
      await press('Photo sent');
      await press('Done');
      expect(choice?.prescriptionId, 'rx-photo');
    });

    testWidgets('type it in saves the power and selects it', (
      WidgetTester tester,
    ) async {
      final _FakeRepo repo = _FakeRepo(<SavedPrescriptionRef>[]);
      final _Outcome outcome = await _open(
        tester,
        repo: repo,
        reduceMotion: true,
      );
      await tester.tap(find.text('Single vision'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Continue to your power'));
      await tester.pumpAndSettle();
      expect(find.text('No saved prescriptions yet'), findsOneWidget);

      // Scroll to the option below it, so "Type it in" clears the sheet's
      // sticky footer before the tap.
      await tester.scrollUntilVisible(
        find.text('Upload a photo'),
        120,
        scrollable: find.byType(Scrollable).last,
      );
      await tester.tap(find.text('Type it in'));
      await tester.pumpAndSettle();
      expect(find.text('Type in your power'), findsOneWidget);
      expect(find.text('For Nairobi Round'), findsOneWidget);

      // Saving with nothing chosen explains what is missing.
      await tester.tap(find.text('Save my power'));
      await tester.pumpAndSettle();
      expect(
        find.text('Choose the sphere (SPH) for both eyes.'),
        findsOneWidget,
      );

      await tester.tap(find.byKey(const ValueKey<String>('same-power')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey<String>('sph-right')));
      await tester.pumpAndSettle();
      // The sheet opens on 0.00, so nearby powers are in view.
      await tester.tap(find.byKey(const ValueKey<String>('option-\u22120.75')));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Save my power'));
      await tester.pumpAndSettle();

      expect(repo.savedInput?.sphereRight, -0.75);
      expect(repo.savedInput?.sphereLeft, -0.75);
      // Back on step 3 with the new prescription listed and chosen.
      expect(find.text('Type in your power'), findsNothing);
      expect(find.text('Typed in by you'), findsOneWidget);

      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      expect(outcome.choice?.prescriptionId, 'rx-new');
    });

    testWidgets('typing it in asks for the health-data consent first', (
      WidgetTester tester,
    ) async {
      final _FakeRepo repo = _FakeRepo(<SavedPrescriptionRef>[]);
      final _FakeConsent consent = _FakeConsent(accepted: false);
      await _open(tester, repo: repo, consent: consent, reduceMotion: true);
      await tester.tap(find.text('Single vision'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Continue to your power'));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(
        find.text('Upload a photo'),
        120,
        scrollable: find.byType(Scrollable).last,
      );
      await tester.tap(find.text('Type it in'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey<String>('same-power')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey<String>('sph-right')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey<String>('option-\u22120.75')));
      await tester.pumpAndSettle();

      // "Not now" saves nothing and leaves the form as it was typed.
      await tester.tap(find.text('Save my power'));
      await tester.pumpAndSettle();
      expect(find.text('Your eye-health information'), findsOneWidget);
      await tester.tap(find.text('Not now'));
      await tester.pumpAndSettle();
      expect(repo.savedInput, isNull);
      expect(consent.accepted, isFalse);
      expect(find.text('Type in your power'), findsOneWidget);
      expect(find.textContaining('0.75'), findsWidgets);

      // Agreeing records the consent, then saves.
      await tester.tap(find.text('Save my power'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('I agree'));
      await tester.pumpAndSettle();
      expect(consent.accepted, isTrue);
      expect(repo.savedInput?.sphereRight, -0.75);
      expect(find.text('Typed in by you'), findsOneWidget);
    });

    testWidgets('the full form, with cylinder and PD per eye, fits and saves', (
      WidgetTester tester,
    ) async {
      final _FakeRepo repo = _FakeRepo(<SavedPrescriptionRef>[]);
      await _open(tester, repo: repo, reduceMotion: true);
      await tester.tap(find.text('Single vision'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Continue to your power'));
      await tester.pumpAndSettle();
      // Scroll to the option below it, so "Type it in" clears the sheet's
      // sticky footer before the tap.
      await tester.scrollUntilVisible(
        find.text('Upload a photo'),
        120,
        scrollable: find.byType(Scrollable).last,
      );
      await tester.tap(find.text('Type it in'));
      await tester.pumpAndSettle();

      Future<void> pick(String field, String option) async {
        await tester.ensureVisible(find.byKey(ValueKey<String>(field)));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(ValueKey<String>(field)));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(ValueKey<String>('option-$option')));
        await tester.pumpAndSettle();
      }

      await tester.tap(find.byKey(const ValueKey<String>('has-cylinder')));
      await tester.pumpAndSettle();
      await pick('sph-right', '+0.50');
      await pick('sph-left', '0.00');
      await pick('cyl-right', '\u22120.25');

      // A cylinder with no axis is caught before anything is sent.
      await tester.tap(find.text('Save my power'));
      await tester.pumpAndSettle();
      expect(find.textContaining('axis for your right eye'), findsOneWidget);
      expect(repo.savedInput, isNull);

      await tester.ensureVisible(
        find.byKey(const ValueKey<String>('axis-right')),
      );
      await tester.enterText(
        find.descendant(
          of: find.byKey(const ValueKey<String>('axis-right')),
          matching: find.byType(TextField),
        ),
        '180',
      );
      await tester.scrollUntilVisible(
        find.byKey(const ValueKey<String>('pd-per-eye')),
        120,
        scrollable: find.byType(Scrollable).last,
      );
      await tester.tap(find.byKey(const ValueKey<String>('pd-per-eye')));
      await tester.pumpAndSettle();
      await pick('pd-right', '31');
      await pick('pd-left', '31.5');

      await tester.tap(find.text('Save my power'));
      await tester.pumpAndSettle();

      final ManualPowerInput sent = repo.savedInput!;
      expect(sent.toJson(), <String, dynamic>{
        'sphere_od': 0.5,
        'sphere_os': 0,
        'cyl_od': -0.25,
        'axis_od': 180,
        'pd_od': 31,
        'pd_os': 31.5,
      });
    });

    testWidgets('book an eye test resolves as send it later', (
      WidgetTester tester,
    ) async {
      final _Outcome outcome = await _open(tester);
      await tester.tap(find.text('Progressive'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Continue to your power'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Book an eye test'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      expect(outcome.choice?.vision.id, 'v2');
      expect(outcome.choice?.prescriptionLater, isTrue);
    });

    testWidgets('back from a later step asks before leaving', (
      WidgetTester tester,
    ) async {
      final _Outcome outcome = await _open(tester);
      await tester.tap(find.text('Single vision'));
      await tester.pumpAndSettle();

      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      expect(find.text('Leave without your lenses?'), findsOneWidget);

      await tester.tap(find.text('Keep choosing'));
      await tester.pumpAndSettle();
      expect(find.text('Add to your lenses'), findsOneWidget);
      expect(outcome.resolved, isFalse);

      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Leave'));
      await tester.pumpAndSettle();
      expect(outcome.resolved, isTrue);
      expect(outcome.choice, isNull);
    });

    testWidgets('signed out: no saved list, still can send it later', (
      WidgetTester tester,
    ) async {
      await _open(tester, signedIn: false);
      await tester.tap(find.text('Single vision'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Continue to your power'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Sign in to use a saved'), findsOneWidget);
      expect(find.text('Type it in'), findsNothing);
      expect(find.text('Send it after you order'), findsOneWidget);
      await tester.scrollUntilVisible(
        find.byKey(const ValueKey<String>('power-sign-in')),
        120,
        scrollable: find.byType(Scrollable).last,
      );
    });

    testWidgets('"Use this prescription" is selected when lenses are picked', (
      WidgetTester tester,
    ) async {
      final _Outcome outcome = await _open(
        tester,
        chosenPrescription: 'rx-typed',
      );
      await tester.tap(find.text('Single vision'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Continue to your power'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      expect(outcome.choice?.prescriptionId, 'rx-typed');
    });

    testWidgets('opens on the previous choice when changing lenses', (
      WidgetTester tester,
    ) async {
      await _open(
        tester,
        initial: LensChoice(
          vision: single,
          coatings: <LensOption>[blue],
          prescriptionLater: true,
        ),
      );
      // The previous lens type is marked; tapping it carries on.
      await tester.tap(find.text('Single vision'));
      await tester.pumpAndSettle();
      expect(find.text('1 added'), findsOneWidget);
    });

    testWidgets('with no coatings on sale, step 2 is skipped', (
      WidgetTester tester,
    ) async {
      final _Outcome outcome = await _open(
        tester,
        options: <LensOption>[frameOnly, single],
      );
      await tester.tap(find.text('Single vision'));
      await tester.pumpAndSettle();
      expect(find.text('Add to your lenses'), findsNothing);
      expect(find.text('Add your power'), findsOneWidget);
      await tester.tap(find.text('Send it after you order'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      expect(outcome.choice?.coatings, isEmpty);
      expect(outcome.choice?.prescriptionLater, isTrue);
    });

    testWidgets('no lens options: an empty state, not a blank screen', (
      WidgetTester tester,
    ) async {
      await _open(tester, options: <LensOption>[], reduceMotion: true);
      expect(
        find.text('Lens choices are not available right now'),
        findsOneWidget,
      );
    });
  });
}

extension on LensOption {
  LensOption get copyWithNoDescription => LensOption(
    id: id,
    code: code,
    kind: kind,
    name: name,
    priceKes: priceKes,
    requiresPrescription: requiresPrescription,
  );
}
