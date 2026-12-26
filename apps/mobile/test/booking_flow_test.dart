import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/features/clinical/data/appointments_repository.dart';
import 'package:optex_mobile/features/clinical/data/contact_profile_repository.dart';
import 'package:optex_mobile/features/clinical/domain/appointment.dart';
import 'package:optex_mobile/features/clinical/domain/booking_options.dart';
import 'package:optex_mobile/features/clinical/domain/clinic_branch.dart';
import 'package:optex_mobile/features/clinical/domain/clinical_json.dart';
import 'package:optex_mobile/features/clinical/domain/nairobi_time.dart';
import 'package:optex_mobile/features/clinical/state/appointments_providers.dart';
import 'package:optex_mobile/features/clinical/state/booking_options_providers.dart';
import 'package:optex_mobile/features/clinical/state/clinical_providers.dart';
import 'package:optex_mobile/features/clinical/domain/eye_record.dart';
import 'package:optex_mobile/features/clinical/state/eye_care_providers.dart';

/// The booking wizard's rules, and the numbers typed into the eye-care form.
class _Repo extends Fake implements AppointmentsRepository {
  final List<String?> askedFor = <String?>[];
  int created = 0;

  /// The customer's visits on the server; [listFails] when they cannot be read.
  final List<Appointment> mine = <Appointment>[];
  bool listFails = false;

  /// The server did as asked, or not, but the answer is lost.
  bool booksAnyway = false;
  bool losesAnswer = false;
  List<String> free = const <String>['09:00', '09:30'];

  static const ApiException dropped = ApiException(
    message: ApiException.unreachable,
    isNetwork: true,
  );

  @override
  Future<List<Appointment>> list() async =>
      listFails ? throw dropped : List<Appointment>.of(mine);

  @override
  Future<Appointment> reschedule({
    required String id,
    required String date,
    required String time,
  }) async {
    if (booksAnyway) mine[0] = visitAt(9, id: id);
    throw dropped;
  }

  /// 4 January 2027 at [hour] in Nairobi.
  static Appointment visitAt(int hour, {String id = 'a1'}) => Appointment(
    id: id,
    branchId: 'b1',
    type: AppointmentType.eyeTest,
    scheduledAt: DateTime.utc(2027, 1, 4, hour - 3),
    status: AppointmentStatus.confirmed,
    createdAt: DateTime.utc(2026, 12, 25),
  );

  @override
  Future<SlotAvailability> slots({
    required String branchId,
    required String date,
    String? optometristId,
    String? consultationTypeId,
  }) async {
    askedFor.add(consultationTypeId);
    return SlotAvailability(branchId: branchId, date: date, slots: free);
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
    if (losesAnswer) {
      if (booksAnyway) {
        mine.add(visitAt(9));
        free = const <String>['09:30'];
      }
      throw dropped;
    }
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

  group('when the answer to a booking is lost', () {
    test('a visit that was booked is shown as booked', () async {
      repo
        ..losesAnswer = true
        ..booksAnyway = true;
      fillUpToConfirm();
      expect(await booking().submit(), isTrue);
      expect(draft().booked?.id, 'a1');
      expect(draft().error, isNull);
      expect(repo.created, 1);
    });

    test('a visit that was not booked can be sent again', () async {
      repo.losesAnswer = true;
      fillUpToConfirm();
      expect(await booking().submit(), isFalse);
      expect(draft().error, ApiException.unreachable);
      repo.losesAnswer = false;
      expect(await booking().submit(), isTrue);
      expect(repo.created, 2);
    });

    test('not knowing says so, and the next try finds it', () async {
      repo
        ..losesAnswer = true
        ..booksAnyway = true
        ..listFails = true;
      fillUpToConfirm();
      expect(await booking().submit(), isFalse);
      expect(draft().error, contains('may be booked'));
      expect(await booking().submit(), isFalse);
      expect(repo.created, 1);

      repo.listFails = false;
      expect(await booking().submit(), isTrue);
      expect(repo.created, 1);
    });

    test('a moved visit counts as moved', () async {
      repo.mine.add(_Repo.visitAt(10));
      final AppointmentActionsController actions = c.read(
        appointmentActionsProvider.notifier,
      );
      Future<String?> move() async => (await actions.reschedule(
        appointment: _Repo.visitAt(10),
        date: '2027-01-04',
        time: '09:00',
      ))?.message;
      expect(await move(), ApiException.unreachable);
      repo.booksAnyway = true;
      expect(await move(), isNull);
      // Its own new time is not free any more.
      repo.free = const <String>['09:30'];
      expect(await move(), isNull);
    });
  });

  test(
    'opening the wizard again drops the old error, not the choices',
    () async {
      fillUpToConfirm();
      repo.free = const <String>['09:30'];
      expect(await booking().submit(), isFalse);
      expect(draft().error, contains('was taken'));
      booking().reopen();
      expect(draft().error, isNull);
      expect(draft().branch, _westlands);
      expect(draft().step, BookingStep.slot);
    },
  );

  test('only a time that is gone has to be picked again', () async {
    final AppointmentActionsController actions = c.read(
      appointmentActionsProvider.notifier,
    );
    Future<MoveProblem?> move() => actions.reschedule(
      appointment: _Repo.visitAt(10),
      date: '2027-01-04',
      time: '09:00',
    );
    expect((await move())?.timeGone, isFalse);
    repo.free = const <String>['09:30'];
    expect((await move())?.timeGone, isTrue);
  });

  test('days to a visit are counted on the calendar in Nairobi', () {
    // Friday 25 December 2026, 21:26 in Nairobi.
    final DateTime friday = DateTime.utc(2026, 12, 25, 18, 26);
    String until(int day, int hour) =>
        formatRelative(DateTime.utc(2026, 12, day, hour - 3), from: friday);
    expect(until(26, 9), 'in 11 hours');
    expect(until(27, 9), 'in 2 days');
    expect(until(28, 9), 'in 3 days');
    expect(until(28, 23), 'in 3 days');
    expect(
      formatRelative(DateTime.utc(2026, 12, 22, 6), from: friday),
      '3 days ago',
    );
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

  test('a power that no lens has is refused; a strong real one is not', () {
    IntakeErrors check(EyeReading r) =>
        validateStep(IntakeStep.prescription, EyeRecordDraft(rightEye: r));
    expect(
      check(const EyeReading(sphere: -99))['od.sphere'],
      'Between -30 and 30.',
    );
    expect(check(const EyeReading(cylinder: 20)).keys, <String>['od.cylinder']);
    expect(check(const EyeReading(add: -1)).keys, <String>['od.add']);
    expect(check(const EyeReading(pd: 3)).keys, <String>['od.pd']);
    expect(
      check(
        const EyeReading(sphere: -18.5, cylinder: -4, axis: 90, add: 3, pd: 31),
      ),
      isEmpty,
    );
    expect(check(const EyeReading(pd: 63)), isEmpty);
  });

  test('an untouched field follows the profile, a typed one does not', () {
    final IntakeController intake = c.read(intakeControllerProvider.notifier)
      ..prefill(name: 'Jane', email: 'j@example.com')
      ..update((EyeRecordDraft d) => d.copyWith(fullName: 'Tom'))
      ..prefill(name: 'Jane Two', phone: '0722', email: 'new@example.com');
    final EyeRecordDraft form = c.read(intakeControllerProvider).draft;
    expect(form.fullName, 'Tom');
    expect(form.phone, '0722');
    expect(form.email, 'new@example.com');
    intake.reset();

    final BookingController booking = c.read(bookingControllerProvider.notifier)
      ..prefill(name: 'Jane')
      ..setContactName('Tom')
      ..prefill(name: 'Jane Two', phone: '0722');
    expect(c.read(bookingControllerProvider).contactName, 'Tom');
    expect(c.read(bookingControllerProvider).contactPhone, '0722');
    booking
      ..reset()
      ..prefill(name: 'Jane');
    expect(c.read(bookingControllerProvider).contactName, 'Jane');
  });

  test('details we filled in are not an unfinished form', () {
    IntakeState form() => c.read(intakeControllerProvider);
    final IntakeController intake = c.read(intakeControllerProvider.notifier)
      ..prefill(name: 'Jane', phone: '0712345678', email: 'j@example.com');
    expect(form().draft.fullName, 'Jane');
    expect(form().started, isFalse);

    // Moving on from our details is starting.
    expect(intake.next(), isTrue);
    expect(form().started, isTrue);

    intake
      ..reset()
      ..prefill(name: 'Jane')
      ..update((EyeRecordDraft d) => d.copyWith(age: '34'));
    expect(form().started, isTrue);
  });
}
