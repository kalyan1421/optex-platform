import 'package:flutter/material.dart';
import 'package:flutter/services.dart'
    show MissingPluginException, PlatformException;

import '../../../ui_kit/phosphor.dart';
import '../../data/appointment_calendar.dart';
import '../../domain/appointment.dart';
import '../../domain/clinic_branch.dart';

/// "Add to calendar" for a booked visit: title, branch address, time and a
/// reminder, handed to the device calendar's own new-event sheet.
class AddToCalendarButton extends StatelessWidget {
  const AddToCalendarButton({
    super.key,
    required this.appointment,
    this.branch,
    this.calendar = const AppointmentCalendar(),
    this.dense = false,
  });

  final Appointment appointment;
  final ClinicBranch? branch;
  final AppointmentCalendar calendar;

  /// A text button for inside a card, rather than a full-width outline.
  final bool dense;

  Future<void> _add(BuildContext context) async {
    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    bool ok;
    try {
      ok = await calendar.add(appointment, branch: branch);
    } on PlatformException {
      ok = false;
    } on MissingPluginException {
      ok = false;
    }
    if (ok) return;
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(
        const SnackBar(
          content: Text(
            'No calendar app could take this event. '
            'Your booking is still confirmed.',
          ),
        ),
      );
  }

  @override
  Widget build(BuildContext context) {
    const Icon icon = Icon(PhosphorIconsRegular.calendarCheck, size: 18);
    const Text label = Text('Add to calendar');
    return dense
        ? TextButton.icon(
            onPressed: () => _add(context),
            icon: icon,
            label: label,
          )
        : OutlinedButton.icon(
            onPressed: () => _add(context),
            icon: icon,
            label: label,
          );
  }
}
