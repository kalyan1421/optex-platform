import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/features/clinical/data/contact_profile_repository.dart';
import 'package:optex_mobile/features/clinical/domain/appointment.dart';
import 'package:optex_mobile/features/clinical/domain/booking_options.dart';
import 'package:optex_mobile/features/clinical/domain/clinic_branch.dart';
import 'package:optex_mobile/features/clinical/state/appointments_providers.dart';
import 'package:optex_mobile/features/clinical/state/booking_options_providers.dart';
import 'package:optex_mobile/features/clinical/state/clinical_providers.dart';
import 'package:optex_mobile/features/clinical/ui/appointment_booking_screen.dart';
import 'package:optex_mobile/features/clinical/ui/appointments_screen.dart';
import 'package:optex_mobile/features/clinical/ui/widgets/slot_pickers.dart';

/// Appointments list and the booking wizard, after the redesign.
void main() {
  const ClinicBranch westlands = ClinicBranch(
    id: 'b-west',
    name: 'Optex Westlands',
    address: 'Sarit Centre, Westlands, Nairobi',
  );
  const ClinicBranch nyali = ClinicBranch(
    id: 'b-nyali',
    name: 'Optex Nyali',
    address: 'City Mall, Nyali, Mombasa',
  );

  Appointment appointment({
    required String id,
    required DateTime at,
    AppointmentStatus status = AppointmentStatus.confirmed,
  }) => Appointment(
    id: id,
    branchId: westlands.id,
    type: AppointmentType.eyeTest,
    scheduledAt: at,
    status: status,
    createdAt: DateTime.utc(2026, 1, 1),
  );

  Future<void> pump(
    WidgetTester tester,
    Widget home, {
    List<Appointment> appointments = const <Appointment>[],
    Future<List<ConsultationTypeOption>> Function()? types,
  }) async {
    tester.view.physicalSize = const Size(375, 812);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      ProviderScope(
        retry: (int _, Object _) => null,
        overrides: [
          appointmentsProvider.overrideWithValue(AsyncData(appointments)),
          clinicBranchesProvider.overrideWithValue(
            const AsyncData(<ClinicBranch>[westlands, nyali]),
          ),
          consultationTypesProvider.overrideWith(
            (Ref ref) async =>
                await types?.call() ?? const <ConsultationTypeOption>[],
          ),
          contactProfileProvider.overrideWithValue(
            const AsyncData(
              ContactProfile(
                fullName: 'Achieng Otieno',
                phone: '+254700111222',
              ),
            ),
          ),
          branchOptometristsProvider.overrideWith(
            (Ref ref, String _) async => const <OptometristOption>[],
          ),
          slotsProvider.overrideWith(
            (Ref ref, SlotQuery q) async => SlotAvailability(
              branchId: q.branchId,
              date: q.date,
              slots: const <String>['09:00', '09:30', '14:00', '17:30'],
            ),
          ),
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

  group('AppointmentsScreen', () {
    testWidgets('splits upcoming from past, with date and time chips and '
        'actions, no overflow at 375x812', (WidgetTester tester) async {
      final DateTime soon = DateTime.now().toUtc().add(const Duration(days: 3));
      await pump(
        tester,
        const AppointmentsScreen(),
        appointments: <Appointment>[
          appointment(id: 'a1', at: soon),
          appointment(
            id: 'a2',
            at: DateTime.utc(2026, 3, 2, 7),
            status: AppointmentStatus.completed,
          ),
        ],
      );

      expect(find.text('My appointments'), findsOneWidget);
      expect(find.text('Coming up'), findsOneWidget);
      expect(find.text('Optex Westlands'), findsWidgets);
      expect(find.text('Reschedule'), findsOneWidget);
      expect(find.text('Cancel'), findsOneWidget);
      expect(find.text('Add to calendar'), findsOneWidget);
      expect(find.text('Book a visit'), findsOneWidget);
      await tester.scrollUntilVisible(
        find.text('Past'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('Past'), findsOneWidget);
      // The past visit's date chip: Monday 2 March 2026, 10:00 Nairobi.
      expect(find.text('Mon 2 Mar'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('no bookings shows the empty state with a way to book', (
      WidgetTester tester,
    ) async {
      await pump(tester, const AppointmentsScreen());
      expect(find.text('No appointments yet'), findsOneWidget);
      expect(find.text('Book an eye test'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });

  // The empty page's picture never stops moving, so no `pumpAndSettle`.
  Future<void> settleOn(WidgetTester tester) async {
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
  }

  testWidgets('while the list is asked again, an old answer is not passed off '
      'as the new one', (WidgetTester tester) async {
    Completer<List<Appointment>> answer = Completer<List<Appointment>>()
      ..complete(const <Appointment>[]);
    await tester.pumpWidget(
      ProviderScope(
        retry: (int _, Object _) => null,
        overrides: [
          appointmentsProvider.overrideWith((Ref ref) => answer.future),
          clinicBranchesProvider.overrideWithValue(
            const AsyncData(<ClinicBranch>[westlands]),
          ),
        ],
        child: const MaterialApp(home: AppointmentsScreen()),
      ),
    );
    await settleOn(tester);
    expect(find.text('No appointments yet'), findsOneWidget);

    final ProviderContainer container = ProviderScope.containerOf(
      tester.element(find.byType(AppointmentsScreen)),
    );
    final Appointment booked = appointment(
      id: 'a1',
      at: DateTime.now().toUtc().add(const Duration(days: 5)),
    );
    answer = Completer<List<Appointment>>();
    container.invalidate(appointmentsProvider);
    await settleOn(tester);
    expect(find.text('No appointments yet'), findsNothing);
    answer.complete(<Appointment>[booked]);
    await settleOn(tester);
    expect(find.text('Coming up'), findsOneWidget);
    expect(find.byType(LinearProgressIndicator), findsNothing);

    answer = Completer<List<Appointment>>();
    container.invalidate(appointmentsProvider);
    await settleOn(tester);
    expect(find.text('Coming up'), findsOneWidget);
    expect(find.byType(LinearProgressIndicator), findsOneWidget);
    answer.complete(<Appointment>[booked]);
    await settleOn(tester);
  });

  group('AppointmentBookingScreen', () {
    testWidgets('kinds of visit that did not load are said to be missing, and '
        'the booking can go on', (WidgetTester tester) async {
      bool up = false;
      await pump(
        tester,
        const AppointmentBookingScreen(initialBranchId: 'b-nyali'),
        types: () async => up
            ? const <ConsultationTypeOption>[]
            : throw const ApiException(message: 'down', statusCode: 503),
      );
      final Finder next = find.widgetWithText(FilledButton, 'Continue');
      await tester.tap(next);
      await tester.pumpAndSettle();
      final Finder notice = find.textContaining('did not load');
      expect(notice, findsOneWidget);
      expect(tester.widget<FilledButton>(next).onPressed, isNotNull);

      up = true;
      final Finder again = find.widgetWithText(TextButton, 'Try again');
      await tester.ensureVisible(again);
      await tester.tap(again);
      await tester.pumpAndSettle();
      expect(notice, findsNothing);
    });

    testWidgets('a preselected branch walks through day, grouped times and '
        'details without overflow', (WidgetTester tester) async {
      await pump(
        tester,
        const AppointmentBookingScreen(initialBranchId: 'b-nyali'),
      );

      expect(find.text('Step 1 of 5'), findsOneWidget);
      expect(find.text('Choose a branch'), findsOneWidget);
      // Preselected from the branch locator, so Continue is live.
      final Finder cta = find.widgetWithText(FilledButton, 'Continue');
      expect(tester.widget<FilledButton>(cta).onPressed, isNotNull);
      expect(tester.takeException(), isNull);

      await tester.tap(cta);
      await tester.pumpAndSettle();
      expect(find.text('What do you need?'), findsOneWidget);
      expect(find.text('Optex Nyali'), findsOneWidget);

      await tester.tap(find.widgetWithText(FilledButton, 'Continue'));
      await tester.pumpAndSettle();
      expect(find.text('Pick a day'), findsWidgets);
      await tester.tap(find.text('Today'));
      await tester.pumpAndSettle();

      await tester.tap(find.widgetWithText(FilledButton, 'Continue'));
      await tester.pumpAndSettle();
      expect(find.text('Morning'), findsOneWidget);
      expect(find.text('Afternoon'), findsOneWidget);
      expect(find.text('Evening'), findsOneWidget);
      expect(tester.takeException(), isNull);

      await tester.tap(find.text('9:30 AM'));
      await tester.pumpAndSettle();
      final Finder withTime = find.widgetWithText(
        FilledButton,
        'Continue with 9:30 AM',
      );
      expect(withTime, findsOneWidget);

      await tester.tap(withTime);
      await tester.pumpAndSettle();
      expect(find.text('Confirm your visit'), findsOneWidget);
      expect(find.text('Who is coming in?'), findsOneWidget);
      expect(find.text('Achieng Otieno'), findsOneWidget);
      expect(find.text('Confirm booking'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('without a branch, Continue waits for a choice', (
      WidgetTester tester,
    ) async {
      await pump(tester, const AppointmentBookingScreen());
      final Finder cta = find.widgetWithText(FilledButton, 'Choose a branch');
      expect(tester.widget<FilledButton>(cta).onPressed, isNull);

      await tester.tap(find.text('Optex Westlands'));
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<FilledButton>(find.widgetWithText(FilledButton, 'Continue'))
            .onPressed,
        isNotNull,
      );
    });
  });

  test('DayPart groups by Nairobi hour', () {
    expect(DayPart.of('09:00'), DayPart.morning);
    expect(DayPart.of('12:00'), DayPart.afternoon);
    expect(DayPart.of('16:59'), DayPart.afternoon);
    expect(DayPart.of('17:00'), DayPart.evening);
  });
}
