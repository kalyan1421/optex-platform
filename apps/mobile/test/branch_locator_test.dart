import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/account/data/branches_repository.dart';
import 'package:optex_mobile/features/account/domain/branch.dart';
import 'package:optex_mobile/features/account/state/branch_providers.dart';
import 'package:optex_mobile/features/account/state/wishlist_providers.dart';
import 'package:optex_mobile/features/account/ui/branch_locator_screen.dart';
import 'package:optex_mobile/features/commerce/state/cart_providers.dart';

/// S17: the Branches tab — status line, filters, closures and layout.

Map<String, dynamic> _allWeek(String open, String close) => <String, dynamic>{
  for (final String d in <String>[
    'mon',
    'tue',
    'wed',
    'thu',
    'fri',
    'sat',
    'sun',
  ])
    d: <String>[open, close],
};

Branch _branch(
  String id,
  String name, {
  Map<String, dynamic>? hours,
  String? town,
  String? phone = '+254700000000',
}) => Branch.fromJson(<String, dynamic>{
  'id': id,
  'slug': id,
  'name': name,
  'address': '$name Street, Nairobi',
  'phone': phone,
  'town': town,
  'hours': hours,
});

class _FakeBranches extends Fake implements BranchesRepository {
  _FakeBranches(this.branches, {this.closures = const <String, String>{}});

  final List<Branch> branches;
  final Map<String, String> closures;

  @override
  Future<List<Branch>> list({String? query}) async => branches;

  @override
  Future<String?> closedReasonOn({
    required String branchId,
    required String date,
  }) async => closures[branchId];
}

void main() {
  // Nairobi wall-clock times on Wednesday 9 December 2026.
  final DateTime wed10am = DateTime.utc(2026, 12, 9, 10);
  final DateTime wed7am = DateTime.utc(2026, 12, 9, 7);
  final DateTime wed8pm = DateTime.utc(2026, 12, 9, 20);

  final BranchHours weekdays = BranchHours.fromJson(<String, dynamic>{
    'mon': <String>['09:00', '18:00'],
    'tue': <String>['09:00', '18:00'],
    'wed': <String>['09:00', '18:00'],
    'thu': <String>['09:00', '18:00'],
    'fri': <String>['09:00', '18:00'],
  });

  group('BranchStatus.of', () {
    test('open now, with the closing time', () {
      final BranchStatus s = BranchStatus.of(weekdays, wed10am);
      expect(s.state, OpenState.open);
      expect(s.headline, 'Open now');
      expect(s.detail, contains('until'));
    });

    test('before opening says when it opens today', () {
      final BranchStatus s = BranchStatus.of(weekdays, wed7am);
      expect(s.state, OpenState.closed);
      expect(s.detail, startsWith('opens '));
      expect(s.detail, isNot(contains('tomorrow')));
    });

    test('after closing points at the next open day', () {
      final BranchStatus s = BranchStatus.of(weekdays, wed8pm);
      expect(s.state, OpenState.closed);
      expect(s.detail, contains('tomorrow'));
      // Friday evening skips the closed weekend.
      final BranchStatus fri = BranchStatus.of(
        weekdays,
        DateTime.utc(2026, 12, 11, 20),
      );
      expect(fri.detail, contains('Monday'));
    });

    test('a closure overrides the weekly hours', () {
      final BranchStatus s = BranchStatus.of(
        weekdays,
        wed10am,
        closure: 'Jamhuri Day',
      );
      expect(s.state, OpenState.closed);
      expect(s.headline, 'Closed today');
      expect(s.detail, 'Jamhuri Day');
    });

    test('no hours is unknown, not closed', () {
      final BranchStatus s = BranchStatus.of(
        const BranchHours(<int, DayHours>{}),
        wed10am,
      );
      expect(s.state, OpenState.unknown);
    });
  });

  group('BranchFilter', () {
    final List<BranchDistance> all = <BranchDistance>[
      BranchDistance(
        branch: _branch(
          'a',
          'Westlands',
          hours: _allWeek('00:00', '23:59'),
          town: 'Nairobi',
        ),
      ),
      BranchDistance(
        branch: _branch(
          'b',
          'Nyali',
          hours: <String, dynamic>{
            'wed': <String>['09:00', '18:00'],
          },
          town: 'Mombasa',
        ),
      ),
      BranchDistance(branch: _branch('c', 'Kisumu Mall', town: 'Kisumu')),
    ];

    test('search matches name, address or town', () {
      expect(
        const BranchFilter(query: 'mombasa')
            .apply(all, now: wed10am)
            .map((BranchDistance e) => e.branch.id),
        <String>['b'],
      );
    });

    test('open now drops closed, unknown and holiday-closed branches', () {
      expect(
        const BranchFilter(openNow: true)
            .apply(all, now: wed10am)
            .map((BranchDistance e) => e.branch.id),
        <String>['a', 'b'],
      );
      expect(
        const BranchFilter(openNow: true)
            .apply(
              all,
              now: wed10am,
              closedToday: <String, String>{'a': 'Jamhuri Day'},
            )
            .map((BranchDistance e) => e.branch.id),
        <String>['b'],
      );
    });

    test('open Sunday and town', () {
      expect(
        const BranchFilter(openSunday: true)
            .apply(all, now: wed10am)
            .map((BranchDistance e) => e.branch.id),
        <String>['a'],
      );
      expect(
        const BranchFilter(town: 'Kisumu')
            .apply(all, now: wed10am)
            .map((BranchDistance e) => e.branch.id),
        <String>['c'],
      );
    });

    test('chips are only offered when they would change something', () {
      final List<Branch> branches = <Branch>[
        for (final BranchDistance e in all) e.branch,
      ];
      expect(BranchFilter.townsOf(branches), <String>[
        'Kisumu',
        'Mombasa',
        'Nairobi',
      ]);
      expect(BranchFilter.sundayMatters(branches), isTrue);
      expect(BranchFilter.townsOf(branches.take(1)), isEmpty);
    });
  });

  group('BranchLocatorScreen', () {
    Future<void> pumpLocator(
      WidgetTester tester,
      BranchesRepository repo,
    ) async {
      tester.view.physicalSize = const Size(375, 812);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      // Location permission never asked: the locator must not prompt on open.
      const MethodChannel geolocator = MethodChannel(
        'flutter.baseflow.com/geolocator',
      );
      final List<String> calls = <String>[];
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        geolocator,
        (MethodCall call) async {
          calls.add(call.method);
          return 0; // LocationPermission.denied
        },
      );
      addTearDown(() {
        tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          geolocator,
          null,
        );
        expect(calls, isNot(contains('requestPermission')));
      });
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            branchesRepositoryProvider.overrideWithValue(repo),
            wishlistIdsProvider.overrideWithValue(const <String>{}),
            cartItemCountProvider.overrideWithValue(0),
          ],
          child: MaterialApp(
            builder: (BuildContext context, Widget? child) => MediaQuery(
              data: MediaQuery.of(context).copyWith(disableAnimations: true),
              child: child!,
            ),
            home: const BranchLocatorScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();
    }

    testWidgets('lists branch cards with their actions, no overflow', (
      WidgetTester tester,
    ) async {
      await pumpLocator(
        tester,
        _FakeBranches(<Branch>[
          _branch(
            'a',
            'Optex Westlands with a long branch name for wrapping',
            hours: _allWeek('00:00', '23:59'),
            town: 'Nairobi',
          ),
          _branch('b', 'Optex Nyali', town: 'Mombasa', phone: null),
        ]),
      );

      expect(find.text('Find a branch'), findsOneWidget);
      expect(find.text('Book an eye test here'), findsWidgets);
      expect(find.text('Directions'), findsWidgets);
      expect(find.text('List'), findsOneWidget);
      expect(find.text('Map'), findsOneWidget);
      // The second card, below the fold.
      await tester.scrollUntilVisible(
        find.text('Hours not listed · call ahead'),
        200,
        scrollable: find.byType(Scrollable).last,
      );
      expect(find.text('Hours not listed · call ahead'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('a public holiday shows as closed today', (
      WidgetTester tester,
    ) async {
      await pumpLocator(
        tester,
        _FakeBranches(
          <Branch>[
            _branch('a', 'Optex CBD', hours: _allWeek('00:00', '23:59')),
          ],
          closures: <String, String>{'a': 'Jamhuri Day'},
        ),
      );
      expect(find.text('Closed today · Jamhuri Day'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('search narrows the list and offers a way back', (
      WidgetTester tester,
    ) async {
      await pumpLocator(
        tester,
        _FakeBranches(<Branch>[
          _branch('a', 'Optex Westlands', town: 'Nairobi'),
          _branch('b', 'Optex Nyali', town: 'Mombasa'),
        ]),
      );
      await tester.enterText(find.byType(TextField), 'zzz');
      await tester.pumpAndSettle();
      expect(find.text('No branch matches that'), findsOneWidget);
      await tester.tap(find.text('Clear filters'));
      await tester.pumpAndSettle();
      expect(find.text('2 branches'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('empty directory has an empty state with a retry', (
      WidgetTester tester,
    ) async {
      await pumpLocator(tester, _FakeBranches(const <Branch>[]));
      expect(find.text('No branches listed right now'), findsOneWidget);
      expect(find.text('Try again'), findsOneWidget);
    });
  });
}
