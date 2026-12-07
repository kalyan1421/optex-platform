import 'package:add_2_calendar/add_2_calendar.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/clinical/data/appointment_calendar.dart';
import 'package:optex_mobile/features/clinical/domain/appointment.dart';
import 'package:optex_mobile/features/clinical/domain/clinic_branch.dart';

void main() {
  final Appointment appt = Appointment.fromJson(<String, dynamic>{
    'id': 'a-1',
    'branch_id': 'b-1',
    'type': 'eye_test',
    // 10:30 in Nairobi (UTC+3).
    'scheduled_at': '2026-12-10T07:30:00Z',
    'status': 'confirmed',
    'created_at': '2026-12-01T07:30:00Z',
  });

  test('builds a titled 30-minute event at the branch with a reminder', () {
    final Event e = eventFor(
      appt,
      branch: const ClinicBranch(
        id: 'b-1',
        name: 'Optex CBD',
        address: 'Kimathi Street, Nairobi',
        phone: '+254700000000',
      ),
    );

    expect(e.title, 'Optex: Eye test');
    expect(e.location, 'Optex CBD, Kimathi Street, Nairobi');
    expect(e.startDate.toUtc(), DateTime.utc(2026, 12, 10, 7, 30));
    expect(e.endDate.difference(e.startDate), const Duration(minutes: 30));
    expect(e.timeZone, 'Africa/Nairobi');
    expect(e.iosParams.reminder, const Duration(hours: 1));
    expect(e.description, contains('+254700000000'));
    expect(e.description, contains('Nairobi time'));
  });

  test('still works when the branch has not loaded', () {
    final Event e = eventFor(appt);
    expect(e.location, 'Optex Opticians');
  });
}
