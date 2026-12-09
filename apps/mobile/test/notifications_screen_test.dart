import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/engagement/domain/app_notification.dart';
import 'package:optex_mobile/features/engagement/state/connectivity_providers.dart';
import 'package:optex_mobile/features/engagement/state/notifications_providers.dart';
import 'package:optex_mobile/features/engagement/ui/notifications_screen.dart';

/// The notification centre: grouped by day, an unread dot, the empty state,
/// and no overflow on a 375 × 812 phone.
NotificationFeed _feed = NotificationFeed.empty;

class _Feed extends NotificationsFeedController {
  @override
  Future<NotificationFeed> build() async => _feed;
}

class _Unread extends UnreadCountController {
  @override
  Future<int> build() async => 1;
}

AppNotification _n(String id, DateTime at, {bool read = true}) =>
    AppNotification.fromJson(<String, dynamic>{
      'id': id,
      'category': 'order',
      'title': 'Your order OPX-20261209-0042 is on its way to Westlands',
      'body':
          'Our rider has your new glasses and will call before arriving. '
          'Keep your phone close.',
      'link': null,
      'readAt': read ? at.toIso8601String() : null,
      'createdAt': at.toIso8601String(),
    });

Widget _app() => ProviderScope(
  overrides: [
    notificationsFeedProvider.overrideWith(_Feed.new),
    unreadCountProvider.overrideWith(_Unread.new),
    isOfflineProvider.overrideWithValue(false),
  ],
  child: MaterialApp(theme: AppTheme.light, home: const NotificationsScreen()),
);

void _phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(375 * 3, 812 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

void main() {
  test('day labels: today, yesterday, then the date', () {
    final DateTime now = DateTime(2026, 12, 9, 15);
    expect(notificationDayLabel(DateTime(2026, 12, 9, 8), now), 'Today');
    expect(notificationDayLabel(DateTime(2026, 12, 8, 23), now), 'Yesterday');
    expect(
      notificationDayLabel(DateTime(2026, 12, 2, 9), now),
      'Wednesday 2 December',
    );
    expect(
      notificationDayLabel(DateTime(2025, 11, 30, 9), now),
      '30 November 2025',
    );
  });

  testWidgets('grouped under day headings with an unread dot, no overflow', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    // Midday anchors, so the test cannot straddle midnight.
    final DateTime now = DateTime.now();
    final DateTime noon = DateTime(now.year, now.month, now.day, 12);
    _feed = NotificationFeed(
      items: <AppNotification>[
        _n('1', noon, read: false),
        _n('2', noon.subtract(const Duration(hours: 1))),
        _n('3', noon.subtract(const Duration(days: 1))),
        _n('4', noon.subtract(const Duration(days: 9))),
      ],
      total: 4,
      page: 1,
      pageSize: 20,
    );
    await tester.pumpWidget(_app());
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.text('Today'), findsOneWidget);
    expect(find.text('Yesterday'), findsOneWidget);
    expect(find.byKey(const Key('notification-unread-dot')), findsOneWidget);
    expect(tester.takeException(), isNull);

    await tester.drag(find.byType(ListView).last, const Offset(0, -600));
    await tester.pump(const Duration(milliseconds: 300));
    expect(tester.takeException(), isNull);
  });

  testWidgets('empty: the animated empty state', (WidgetTester tester) async {
    _phone(tester);
    _feed = NotificationFeed.empty;
    await tester.pumpWidget(_app());
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.text('All quiet'), findsOneWidget);
    expect(find.text('Browse frames'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
