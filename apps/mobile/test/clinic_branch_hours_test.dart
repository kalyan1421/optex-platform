import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/clinical/domain/clinic_branch.dart';

/// The one-line hours on the booking wizard's branch cards.
void main() {
  ClinicBranch branch(Map<String, dynamic>? hours) =>
      ClinicBranch(id: 'b', name: 'Optex Test', hours: hours);

  const List<String> nine = <String>['09:00', '18:00'];
  const Map<String, dynamic> weekdays = <String, dynamic>{
    'mon': nine,
    'tue': nine,
    'wed': nine,
    'thu': nine,
    'fri': nine,
  };

  test('names Sunday hours, which it used to leave out', () {
    expect(
      branch(<String, dynamic>{
        ...weekdays,
        'sat': <String>['09:00', '14:00'],
        'sun': <String>['10:00', '16:00'],
      }).hoursSummary,
      'Mon–Fri 09:00–18:00 · Sat 09:00–14:00 · Sun 10:00–16:00',
    );
  });

  test('folds Saturday in when it keeps weekday hours', () {
    expect(
      branch(<String, dynamic>{
        ...weekdays,
        'sat': nine,
        'sun': <String>['10:00', '16:00'],
      }).hoursSummary,
      'Mon–Sat 09:00–18:00 · Sun 10:00–16:00',
    );
  });

  test('says closed for a day with no hours', () {
    expect(
      branch(weekdays).hoursSummary,
      'Mon–Fri 09:00–18:00 · Sat closed · Sun closed',
    );
  });

  test('falls back to a day count when weekdays differ', () {
    expect(
      branch(<String, dynamic>{
        ...weekdays,
        'fri': <String>['09:00', '13:00'],
        'sun': <String>['10:00', '16:00'],
      }).hoursSummary,
      'Open 6 days a week',
    );
    expect(branch(null).hoursSummary, isNull);
  });
}
