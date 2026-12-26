import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../account/ui/widgets/validators.dart';
import '../../../core/providers.dart';
import '../../../core/network/api_exception.dart';
import '../../account/state/account_providers.dart'
    show accountRepositoryProvider, profileProvider;
import '../data/contact_profile_repository.dart' show ContactProfile;
import '../domain/appointment.dart';
import '../domain/booking_options.dart';
import '../domain/clinic_branch.dart';
import '../domain/nairobi_time.dart';
import 'booking_options_providers.dart';
import 'clinical_providers.dart';

/// The caller's bookings, soonest first (the API's own ordering).
final FutureProvider<List<Appointment>> appointmentsProvider =
    FutureProvider<List<Appointment>>((Ref ref) async {
      loadForCustomer(ref, appointmentsProvider);
      return ref.watch(appointmentsRepositoryProvider).list();
    });

/// Active branches for the wizard's first step.
final FutureProvider<List<ClinicBranch>> clinicBranchesProvider =
    FutureProvider<List<ClinicBranch>>(
      (Ref ref) => ref.watch(appointmentsRepositoryProvider).branches(),
    );

/// Identifies one branch-and-date availability query.
///
/// A record rather than two positional args because it is the family key, and
/// `(branchId: …, date: …)` at every call site is far harder to transpose than
/// two bare strings. [optometristId] narrows the slots to one optometrist's
/// free times; null means any available optometrist. [consultationTypeId]
/// leaves only times long enough for that kind of visit.
typedef SlotQuery = ({
  String branchId,
  String date,
  String? optometristId,
  String? consultationTypeId,
});

/// Free slots for a branch on a date.
///
/// Auto-disposed: availability is perishable, and a cached answer from ten
/// minutes ago is exactly the thing that lets a customer pick a slot somebody
/// else already took. Scrolling back to a date re-asks the server.
final slotsProvider = FutureProvider.autoDispose
    .family<SlotAvailability, SlotQuery>(
      (Ref ref, SlotQuery query) => ref
          .watch(appointmentsRepositoryProvider)
          .slots(
            branchId: query.branchId,
            date: query.date,
            optometristId: query.optometristId,
            consultationTypeId: query.consultationTypeId,
          ),
    );

/// The steps of the booking wizard, in order. Mirrors the storefront's flow
/// (branch → what → when → confirm), split one step finer because a phone
/// cannot show a date strip and a slot grid comfortably at once.
enum BookingStep {
  branch,
  service,
  date,
  slot,
  confirm;

  String get title => switch (this) {
    BookingStep.branch => 'Choose a branch',
    BookingStep.service => 'What do you need?',
    BookingStep.date => 'Pick a day',
    BookingStep.slot => 'Pick a time',
    BookingStep.confirm => 'Confirm your visit',
  };
}

/// What the wizard has gathered so far.
class BookingDraft {
  const BookingDraft({
    this.step = BookingStep.branch,
    this.branch,
    this.type = AppointmentType.eyeTest,
    this.date,
    this.time,
    this.notes = '',
    this.contactName = '',
    this.contactPhone = '',
    this.submitting = false,
    this.error,
    this.booked,
    this.contactChecked = false,
    this.consultationTypeId,
    this.optometristId,
  });

  final BookingStep step;
  final ClinicBranch? branch;
  final AppointmentType type;

  /// Nairobi calendar date, `YYYY-MM-DD`.
  final String? date;

  /// Slot key, `HH:MM`.
  final String? time;

  final String notes;
  final String contactName;
  final String contactPhone;
  final bool submitting;
  final String? error;
  final Appointment? booked;

  /// Set once Confirm was pressed with contact details missing; from then on
  /// [nameProblem] and [phoneProblem] are shown under the fields.
  final bool contactChecked;

  /// The branch confirms by text, so a visit needs somebody to reach.
  String? get nameProblem => Validators.fullName(contactName);
  String? get phoneProblem => Validators.addressPhone(contactPhone);

  /// The chosen consultation type; null means the first active one.
  final String? consultationTypeId;

  /// The requested optometrist; null means any available.
  final String? optometristId;

  bool get canAdvance => switch (step) {
    BookingStep.branch => branch != null,
    BookingStep.service => true,
    BookingStep.date => date != null,
    BookingStep.slot => time != null,
    BookingStep.confirm => !submitting,
  };

  /// The instant this draft would book, for display on the confirm step.
  DateTime? get instant =>
      (date != null && time != null) ? instantOf(date!, time!) : null;

  BookingDraft copyWith({
    BookingStep? step,
    ClinicBranch? branch,
    AppointmentType? type,
    String? date,
    String? time,
    String? notes,
    String? contactName,
    String? contactPhone,
    bool? submitting,
    String? error,
    Appointment? booked,
    bool? contactChecked,
    String? consultationTypeId,
    String? optometristId,
    bool clearTime = false,
    bool clearError = false,
    bool clearOptometrist = false,
  }) => BookingDraft(
    step: step ?? this.step,
    branch: branch ?? this.branch,
    type: type ?? this.type,
    date: date ?? this.date,
    time: clearTime ? null : (time ?? this.time),
    notes: notes ?? this.notes,
    contactName: contactName ?? this.contactName,
    contactPhone: contactPhone ?? this.contactPhone,
    submitting: submitting ?? this.submitting,
    error: clearError ? null : (error ?? this.error),
    booked: booked ?? this.booked,
    contactChecked: contactChecked ?? this.contactChecked,
    consultationTypeId: consultationTypeId ?? this.consultationTypeId,
    optometristId: clearOptometrist
        ? null
        : (optometristId ?? this.optometristId),
  );
}

/// One place and time, in the API's own terms.
typedef _Visit = ({String branchId, String date, String time});

extension on _Visit {
  bool isFor(Appointment a) =>
      a.branchId == branchId && a.dateKey == date && a.timeKey == time;
}

/// Drives the booking wizard.
///
/// Held above the widget tree so backing out of a step — or being bounced to
/// the login screen partway through — does not lose the customer's choices.
class BookingController extends Notifier<BookingDraft> {
  @override
  BookingDraft build() {
    ref.watch(customerChangesProvider);
    _unsure = null;
    _filledIn = _noContact;
    return const BookingDraft();
  }

  void reset() {
    _unsure = null;
    _filledIn = _noContact;
    state = const BookingDraft();
  }

  /// The visit a booking was sent for whose answer never came. It may be
  /// booked, so it is looked up before the same visit is sent again.
  _Visit? _unsure;

  static const ({String name, String phone}) _noContact = (name: '', phone: '');

  /// The details [prefill] put in last.
  ({String name, String phone}) _filledIn = _noContact;

  /// Contact details from the profile, into every field the customer has not
  /// changed: a late answer cannot overwrite what is being typed, and a name
  /// or number changed on the profile since reaches a form opened before.
  void prefill({String? name, String? phone}) {
    final ({String name, String phone}) next = (
      name: name ?? '',
      phone: phone ?? '',
    );
    final BookingDraft d = state;
    state = d.copyWith(
      contactName: d.contactName == _filledIn.name ? next.name : null,
      contactPhone: d.contactPhone == _filledIn.phone ? next.phone : null,
    );
    _filledIn = next;
  }

  /// Selecting never advances the step.
  ///
  /// The wizard has a Continue button at the bottom of every step, and having
  /// a tap *also* jump forward means the customer cannot look at what they
  /// picked before committing to it — and makes that button dead weight on the
  /// steps that auto-advanced. One way forward, always the same one.
  void selectBranch(ClinicBranch branch) {
    // Changing branch invalidates the chosen time: the slot grid is per branch,
    // and carrying `09:30` across to a branch that opens at 10:00 would send a
    // time the API will reject.
    final bool changed = state.branch?.id != branch.id;
    // Optometrists are per branch too.
    state = state.copyWith(
      branch: branch,
      step: changed ? _stepWithoutTime() : null,
      clearTime: changed,
      clearOptometrist: changed,
      clearError: true,
    );
  }

  /// A longer visit has fewer free times, so the chosen time is cleared when
  /// the kind of visit changes.
  void selectConsultationType(String id) {
    final bool changed = _consultationTypeId() != id;
    state = state.copyWith(
      consultationTypeId: id,
      step: changed ? _stepWithoutTime() : null,
      clearTime: changed,
      clearError: true,
    );
  }

  /// Where to stand once the time has been cleared. The confirm step cannot
  /// be left standing: its button would do nothing without a time.
  BookingStep _stepWithoutTime() => state.step == BookingStep.confirm
      ? (state.date == null ? BookingStep.date : BookingStep.slot)
      : state.step;

  /// Null means "any available". A different optometrist has different free
  /// times, so the chosen time is cleared when the choice changes.
  void selectOptometrist(String? id) {
    final bool changed = state.optometristId != id;
    state = state.copyWith(
      optometristId: id,
      clearOptometrist: id == null,
      clearTime: changed,
      clearError: true,
    );
  }

  void selectType(AppointmentType type) =>
      state = state.copyWith(type: type, clearError: true);

  void selectDate(String date) {
    final bool changed = state.date != date;
    state = state.copyWith(date: date, clearTime: changed, clearError: true);
  }

  void selectTime(String time) =>
      state = state.copyWith(time: time, clearError: true);

  void setNotes(String value) => state = state.copyWith(notes: value);
  void setContactName(String value) =>
      state = state.copyWith(contactName: value);
  void setContactPhone(String value) =>
      state = state.copyWith(contactPhone: value);

  /// The wizard is opened again: what went wrong last time is old news.
  void reopen() {
    if (state.booked != null) return reset();
    if (state.submitting || state.error == null) return;
    state = state.copyWith(clearError: true);
  }

  void goTo(BookingStep step) =>
      state = state.copyWith(step: step, clearError: true);

  void next() {
    if (!state.canAdvance) return;
    final int index = state.step.index;
    if (index >= BookingStep.values.length - 1) return;
    state = state.copyWith(
      step: BookingStep.values[index + 1],
      clearError: true,
    );
  }

  /// Steps back. Returns false at the first step so the caller can pop the
  /// route instead of trapping the customer inside the wizard.
  bool back() {
    final int index = state.step.index;
    if (index == 0) return false;
    state = state.copyWith(
      step: BookingStep.values[index - 1],
      clearError: true,
    );
    return true;
  }

  /// Whether there is a name and a number to reach the customer on. When not,
  /// the fields say what is missing.
  bool checkContact() {
    if (state.nameProblem == null && state.phoneProblem == null) return true;
    state = state.copyWith(contactChecked: true, clearError: true);
    return false;
  }

  /// Books the visit.
  ///
  /// Re-checks availability immediately before posting. The slot list the
  /// customer chose from may be minutes old, and migration 0018's capacity
  /// trigger will reject an over-subscribed slot server-side anyway — but a
  /// 409 landing on the confirm screen is a much worse experience than being
  /// walked back to a refreshed grid with the taken time already gone. The
  /// re-check narrows the race; it does not pretend to close it, which is why
  /// the 409 path below is handled just as carefully.
  ///
  /// When the answer to the booking itself is lost, the customer's own visits
  /// are read to see whether it went through. Sending it again blind would
  /// book twice, or say "that time was taken" about their own booking.
  Future<bool> submit() async {
    final ClinicBranch? branch = state.branch;
    final String? date = state.date;
    final String? time = state.time;
    if (state.submitting) return false;
    // Already booked: a second tap must not book the visit twice.
    if (state.booked != null) return true;
    if (branch == null || date == null || time == null) {
      goTo(
        branch == null
            ? BookingStep.branch
            : date == null
            ? BookingStep.date
            : BookingStep.slot,
      );
      return false;
    }

    if (!checkContact()) return false;

    state = state.copyWith(submitting: true, clearError: true);
    final repo = ref.read(appointmentsRepositoryProvider);
    final String? optometristId = state.optometristId;
    final String? consultationTypeId = _consultationTypeId();
    final _Visit visit = (branchId: branch.id, date: date, time: time);
    // Visits they already had: not the answer to this one.
    final Set<String> before = <String>{
      if (ref.exists(appointmentsProvider))
        for (final Appointment a
            in ref.read(appointmentsProvider).ownValue ?? <Appointment>[])
          a.id,
    };
    bool sent = false;

    try {
      if (_unsure == visit) {
        final Appointment? mine = await _find(visit, except: before);
        if (mine != null) return _confirmed(mine);
      }
      final SlotAvailability fresh = await repo.slots(
        branchId: branch.id,
        date: date,
        optometristId: optometristId,
        consultationTypeId: consultationTypeId,
      );
      if (!fresh.slots.contains(time)) {
        state = state.copyWith(
          submitting: false,
          step: BookingStep.slot,
          clearTime: true,
          error:
              'That time was taken while you were booking. '
              'Here are the times still free.',
        );
        _refreshSlots(branch.id, date);
        return false;
      }

      await _savePhoneIfMissing();

      sent = true;
      final Appointment created = await repo.create(
        branchId: branch.id,
        date: date,
        time: time,
        type: state.type,
        notes: _composeNotes(),
        consultationTypeId: consultationTypeId,
        optometristId: optometristId,
      );

      return _confirmed(created);
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
      if (sent && e.outcomeUnknown) _unsure = visit;
      if (e.outcomeUnknown && _unsure == visit) {
        // Not sent this time: it was the look at an earlier attempt that
        // failed, so nothing more is known than before.
        bool known = sent;
        if (sent) {
          try {
            final Appointment? mine = await _find(visit, except: before);
            if (mine != null) return _confirmed(mine);
          } catch (_) {
            known = false;
          }
        }
        if (!known) {
          state = state.copyWith(submitting: false, error: _mayBeBooked);
          return false;
        }
      }
      // 409 is the capacity trigger firing on a genuinely concurrent booking —
      // the case the re-check above cannot reach. Send them back to the grid
      // rather than leaving a dead Confirm button.
      // NO_OPTOMETRIST_AVAILABLE: nobody (or not the requested optometrist)
      // is free at that time any more. Same remedy as a taken slot.
      final bool noOptometrist = e.code == 'NO_OPTOMETRIST_AVAILABLE';
      final bool slotGone = e.statusCode == 409 || noOptometrist;
      state = state.copyWith(
        submitting: false,
        step: slotGone ? BookingStep.slot : state.step,
        clearTime: slotGone,
        error: noOptometrist
            ? (optometristId != null
                  ? 'That optometrist is no longer free at this time. '
                        'Please pick another time or choose "Any available".'
                  : 'No optometrist is free at this time any more. '
                        'Please pick another time.')
            : e.message,
      );
      if (slotGone) _refreshSlots(branch.id, date);
      return false;
    }
  }

  static const String _mayBeBooked =
      'The connection dropped before we heard back, so your visit may be '
      'booked. Please check My appointments before trying again.';

  bool _confirmed(Appointment booked) {
    _unsure = null;
    state = state.copyWith(submitting: false, booked: booked, clearError: true);
    ref.invalidate(appointmentsProvider);
    _refreshSlots(booked.branchId, booked.dateKey);
    return true;
  }

  Future<Appointment?> _find(
    _Visit visit, {
    required Set<String> except,
  }) async {
    final List<Appointment> mine = await ref
        .read(appointmentsRepositoryProvider)
        .list();
    for (final Appointment a in mine) {
      if (!a.status.isClosed && visit.isFor(a) && !except.contains(a.id)) {
        return a;
      }
    }
    return null;
  }

  void _refreshSlots(String branchId, String date) => ref.invalidate(
    slotsProvider((
      branchId: branchId,
      date: date,
      optometristId: state.optometristId,
      consultationTypeId: _consultationTypeId(),
    )),
  );

  String? _consultationTypeId() => effectiveConsultationTypeId(
    state,
    ref.read(consultationTypesProvider).value,
  );

  /// The booking text goes to the number on the account. A customer who has
  /// none there and typed one here would otherwise never get it. Best effort:
  /// the number is in the booking's notes either way.
  Future<void> _savePhoneIfMissing() async {
    // The account takes the number without spaces.
    final String phone = state.contactPhone.replaceAll(' ', '');
    final ContactProfile? profile = ref.read(contactProfileProvider).ownValue;
    if (phone.isEmpty || profile == null) return;
    if (profile.phone?.trim().isNotEmpty ?? false) return;
    try {
      await ref.read(accountRepositoryProvider).updateProfile(phone: phone);
      ref.invalidate(contactProfileProvider);
      ref.invalidate(profileProvider);
    } on Object {
      // Not a number the account accepts, or no connection: book anyway.
    }
  }

  /// Mirrors the storefront's note format so branch staff reading the booking
  /// see the same `Contact: Name (phone)` prefix from either client.
  String? _composeNotes() {
    final String name = state.contactName.trim();
    final String phone = state.contactPhone.trim();
    final String body = state.notes.trim();
    final List<String> parts = <String>[
      if (name.isNotEmpty || phone.isNotEmpty)
        'Contact: ${name.isEmpty ? '—' : name}${phone.isEmpty ? '' : ' ($phone)'}',
      if (body.isNotEmpty) body,
    ];
    if (parts.isEmpty) return null;
    // `notes` is capped at 1000 characters by CreateAppointmentDto.
    final String joined = parts.join(' | ');
    return joined.length <= 1000 ? joined : joined.substring(0, 1000);
  }
}

/// The chosen consultation type, else the first active one. Null when the API
/// offers no types (an API without the R5 follow-ups), so it is left out.
///
/// The times shown and the visit booked must use the same one.
String? effectiveConsultationTypeId(
  BookingDraft draft,
  List<ConsultationTypeOption>? types,
) =>
    draft.consultationTypeId ??
    (types == null || types.isEmpty ? null : types.first.id);

final NotifierProvider<BookingController, BookingDraft>
bookingControllerProvider = NotifierProvider<BookingController, BookingDraft>(
  BookingController.new,
);

/// Why a visit was not moved. [timeGone]: the time chosen is no longer free.
typedef MoveProblem = ({String message, bool timeGone});

/// Cancel / reschedule, kept apart from the wizard because they act on an
/// existing booking and are reachable from the list without entering it.
class AppointmentActionsController extends Notifier<bool> {
  /// The state is simply "is an action in flight", which is all the list needs
  /// to disable its buttons.
  @override
  bool build() => false;

  /// Cancels a booking. Returns null on success, or a customer-safe message.
  Future<String?> cancel(String id) async {
    if (state) return null;
    state = true;
    try {
      await ref.read(appointmentsRepositoryProvider).cancel(id);
      ref.invalidate(appointmentsProvider);
      return null;
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
      // The answer was lost, or it was cancelled already: see how it stands.
      if ((e.outcomeUnknown || e.statusCode == 409) &&
          await _isNow(
            id,
            (Appointment a) => a.status == AppointmentStatus.cancelled,
          )) {
        ref.invalidate(appointmentsProvider);
        return null;
      }
      return e.message;
    } finally {
      state = false;
    }
  }

  /// Whether the server now has booking [id] the way [wanted] says. False when
  /// that cannot be found out either.
  Future<bool> _isNow(String id, bool Function(Appointment) wanted) async {
    try {
      final List<Appointment> mine = await ref
          .read(appointmentsRepositoryProvider)
          .list();
      return mine.any((Appointment a) => a.id == id && wanted(a));
    } on Object {
      return false;
    }
  }

  /// Moves a booking. Re-checks the target slot first, for the same reason
  /// [BookingController.submit] does. Null when it was moved.
  Future<MoveProblem?> reschedule({
    required Appointment appointment,
    required String date,
    required String time,
  }) async {
    if (state) return null;
    state = true;
    final repo = ref.read(appointmentsRepositoryProvider);
    final SlotQuery query = (
      branchId: appointment.branchId,
      date: date,
      optometristId: appointment.optometristId,
      consultationTypeId: appointment.consultationTypeId,
    );
    final _Visit target = (
      branchId: appointment.branchId,
      date: date,
      time: time,
    );
    try {
      final SlotAvailability fresh = await repo.slots(
        branchId: query.branchId,
        date: query.date,
        optometristId: query.optometristId,
        consultationTypeId: query.consultationTypeId,
      );
      if (!fresh.slots.contains(time)) {
        ref.invalidate(slotsProvider(query));
        // Taken by this very visit, when an earlier answer was lost.
        if (await _isNow(appointment.id, target.isFor)) {
          ref.invalidate(appointmentsProvider);
          return null;
        }
        return (
          message: 'That time has just been taken. Please choose another.',
          timeGone: true,
        );
      }
      await repo.reschedule(id: appointment.id, date: date, time: time);
      ref.invalidate(appointmentsProvider);
      ref.invalidate(slotsProvider(query));
      return null;
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
      // The time may have gone in the last moment: show what is free now.
      ref.invalidate(slotsProvider(query));
      if (e.outcomeUnknown && await _isNow(appointment.id, target.isFor)) {
        ref.invalidate(appointmentsProvider);
        return null;
      }
      return (message: e.message, timeGone: e.statusCode == 409);
    } finally {
      state = false;
    }
  }
}

final NotifierProvider<AppointmentActionsController, bool>
appointmentActionsProvider =
    NotifierProvider<AppointmentActionsController, bool>(
      AppointmentActionsController.new,
    );
