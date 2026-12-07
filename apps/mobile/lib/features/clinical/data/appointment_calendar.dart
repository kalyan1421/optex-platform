import 'package:add_2_calendar/add_2_calendar.dart';

import '../domain/appointment.dart';
import '../domain/clinic_branch.dart';
import '../domain/nairobi_time.dart';

/// Hands an appointment to the device calendar.
///
/// `add_2_calendar` rather than `device_calendar`: it opens the OS's own
/// "new event" sheet pre-filled (an `ACTION_INSERT` intent on Android,
/// `EKEventEditViewController` on iOS), so the customer sees and confirms the
/// event, picks which calendar it goes in, and the app needs no calendar
/// read/write permission on Android at all.
///
/// Reminder: iOS takes an explicit alarm ([kCalendarReminder] before). The
/// Android insert intent has no reminder extra, so the calendar app applies
/// its own default reminder — the description says when to arrive instead.
class AppointmentCalendar {
  const AppointmentCalendar();

  /// Opens the system sheet. Returns false when no calendar app could take it.
  Future<bool> add(Appointment appointment, {ClinicBranch? branch}) =>
      Add2Calendar.addEvent2Cal(eventFor(appointment, branch: branch));
}

/// The visit length the booking grid uses (`SLOT_MINUTES` in
/// `appointments.service.ts`).
const Duration kAppointmentLength = Duration(minutes: 30);

/// How long before the visit the iOS alarm fires.
const Duration kCalendarReminder = Duration(hours: 1);

/// Branch time zone. Passed explicitly so the event lands at the right
/// instant even when the customer's phone is set to another zone.
const String kBranchTimeZone = 'Africa/Nairobi';

/// The pure part of [AppointmentCalendar.add], split out for tests.
Event eventFor(Appointment appointment, {ClinicBranch? branch}) {
  final DateTime start = appointment.scheduledAt.toLocal();
  final String branchName = branch?.name ?? 'Optex Opticians';
  final String? address = branch?.address;
  final String location = <String>[
    branchName,
    if (address != null && address.trim().isNotEmpty) address.trim(),
  ].join(', ');

  final List<String> lines = <String>[
    '${appointment.type.label} at $branchName.',
    'Booked for ${formatSlotLabel(appointment.timeKey)} (Nairobi time). '
        'Please arrive 10 minutes early and bring your current glasses or '
        'prescription if you have them.',
    if (branch?.phone != null && branch!.phone!.trim().isNotEmpty)
      'Branch phone: ${branch.phone!.trim()}',
    'To move or cancel, open the Optex app > Appointments.',
  ];

  return Event(
    title: 'Optex: ${appointment.type.label}',
    description: lines.join('\n'),
    location: location,
    startDate: start,
    endDate: start.add(kAppointmentLength),
    timeZone: kBranchTimeZone,
    iosParams: const IOSParams(reminder: kCalendarReminder),
  );
}
