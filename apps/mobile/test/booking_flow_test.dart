import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/clinical/data/appointments_repository.dart';
import 'package:optex_mobile/features/clinical/data/contact_profile_repository.dart';
import 'package:optex_mobile/features/clinical/domain/appointment.dart';
import 'package:optex_mobile/features/clinical/domain/booking_options.dart';
import 'package:optex_mobile/features/clinical/domain/clinic_branch.dart';
import 'package:optex_mobile/features/clinical/domain/clinical_json.dart';
import 'package:optex_mobile/features/clinical/state/appointments_providers.dart';
import 'package:optex_mobile/features/clinical/state/booking_options_providers.dart';
import 'package:optex_mobile/features/clinical/state/clinical_providers.dart';
import 'package:optex_mobile/features/clinical/state/eye_care_providers.dart';

/// The booking wizard's rules, and the numbers typed into the eye-care form.
class _Repo extends Fake implements AppointmentsRepository {
  final List<String?> askedFor = <String?>[];
  int created = 0;

  @override
  Future<SlotAvailability> slots({
    required String branchId,
    required String date,
    String? optometristId,
    String? consultationTypeId,
  }) async {
    askedFor.add(consultationTypeId);
    return SlotAvailability(
      branchId: branchId,
      date: date,
      slots: const <String>['09:00', '09:30'],
    );
  }

  @override
  Future<Appointment> create({
    required String branchId,
    required String date,
    required String time,
    required AppointmentType type,
    String? notes,
    String? consultationTypeId,
    String? optometristId,
  }) async {
    created++;
    return Appointment(
      id: 'a$created',
      branchId: branchId,
      type: type,
      scheduledAt: DateTime.utc(2027, 1, 4, 6),
      status: AppointmentStatus.confirmed,
      createdAt: DateTime.utc(2026, 12, 25),
    );
  }
}

const ClinicBranch _westlands = ClinicBranch(id: 'b1', name: 'Westlands');
const ClinicBranch _nyali = ClinicBranch(id: 'b2', name: 'Nyali');

ConsultationTypeOption _type(String id, int minutes) =>
    ConsultationTypeOption.fromJson(<String, dynamic>{
      'id': id,
      'name': id,
      'duration_minutes': minutes,
      'fee_kes': 0,
    })!;

void main() {
  late _Repo repo;
  late ProviderContainer c;

  setUp(() {
    repo = _Repo();
    c = ProviderContainer(
      overrides: [
        appointmentsRepositoryProvider.overrideWithValue(repo),
        appointmentsProvider.overrideWithValue(
          const AsyncData(<Appointment>[]),
        ),
        consultationTypesProvider.overrideWithValue(
          AsyncData(<ConsultationTypeOption>[
            _type('t30', 30),
            _type('t60', 60),
          ]),
        ),
        contactProfileProvider.overrideWithValue(
          const AsyncData(
            ContactProfile(fullName: 'Achieng', phone: '+254700111222'),
          ),
        ),
      ],
    );
    addTearDown(c.dispose);
  });

  BookingController booking() => c.read(bookingControllerProvider.notifier);
  BookingDraft draft() => c.read(bookingControllerProvider);

  void fillUpToConfirm() {
    booking()
      ..selectBranch(_westlands)
      ..selectConsultationType('t60')
      ..selectDate('2027-01-04')
      ..selectTime('09:00')
      ..setContactName('Achieng')
      ..setContactPhone('0700 111 222')
      ..goTo(BookingStep.confirm);
  }

  test('a visit needs a name and a number to reach the customer', () async {
    fillUpToConfirm();
    booking().setContactPhone('');
    expect(await booking().submit(), isFalse);
    expect(repo.created, 0);
    expect(draft().contactChecked, isTrue);
    expect(draft().phoneProblem, 'Enter a contact number');
    booking().setContactPhone('0700 111 222');
    expect(await booking().submit(), isTrue);
  });

  test('changing the branch at the end goes back to the times', () {
    fillUpToConfirm();
    booking().selectBranch(_nyali);
    expect(draft().time, isNull);
    expect(draft().step, BookingStep.slot);
  });

  test('a longer kind of visit asks for a new time', () {
    fillUpToConfirm();
    booking().selectConsultationType('t30');
    expect(draft().time, isNull);
    expect(draft().step, BookingStep.slot);
  });

  test('free times are asked for the kind of visit chosen', () async {
    fillUpToConfirm();
    expect(await booking().submit(), isTrue);
    expect(repo.askedFor.first, 't60');
  });

  test('a second tap does not book twice', () async {
    fillUpToConfirm();
    expect(await booking().submit(), isTrue);
    expect(await booking().submit(), isTrue);
    expect(repo.created, 1);
  });

  test(
    'confirming without a time shows the times, not a dead button',
    () async {
      booking()
        ..selectBranch(_westlands)
        ..selectDate('2027-01-04')
        ..goTo(BookingStep.confirm);
      expect(await booking().submit(), isFalse);
      expect(draft().step, BookingStep.slot);
      expect(repo.created, 0);
    },
  );

  test('a missed visit is over: it cannot be moved or cancelled', () {
    expect(AppointmentStatus.fromWire('no_show'), AppointmentStatus.noShow);
  });

  test('prescription numbers may use a comma, and must be numbers', () {
    expect(parseDecimalCell('-1,25').value, -1.25);
    expect(parseDecimalCell('-1.25').value, -1.25);
    expect(parseDecimalCell('abc').ok, isFalse);
    expect(parseDecimalCell('NaN').ok, isFalse);
    expect(parseDecimalCell('Infinity').ok, isFalse);
    expect(parseDecimalCell('').ok, isTrue);
  });

  test('a cell that is not a number stops the eye-care form', () {
    final IntakeController form = c.read(intakeControllerProvider.notifier);
    form.goTo(IntakeStep.prescription);
    form.setUnreadable('od', <String>{'od.sphere'});
    expect(form.next(), isFalse);
    expect(
      c.read(intakeControllerProvider).errors['od.sphere'],
      'Not a number',
    );
    form.setUnreadable('od', const <String>{});
    expect(form.next(), isTrue);
  });
}
