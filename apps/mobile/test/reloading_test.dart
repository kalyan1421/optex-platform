import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/auth/auth_models.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/core/reloading.dart';

/// The rule every page reloads by: what is on screen stays when a refresh
/// fails, and an error page shows that it is trying again.
const ApiException _down = ApiException(
  message: ApiException.unreachable,
  isNetwork: true,
);
const ApiException _signedOut = ApiException(
  message: 'Unauthorized',
  statusCode: 401,
);

class _Auth extends AuthController {
  @override
  AuthState build() => _as('ann');

  static AuthState _as(String id) => AuthState(
    status: AuthStatus.authenticated,
    user: AuthUser(id: id),
  );

  void signIn(String id) => state = _as(id);
}

Future<String> Function() _load = () async => 'first';

class _Page extends AsyncNotifier<String> with KeepsContent<String> {
  @override
  Future<String> build() => _load();

  Future<Object?> refresh() => reload(_load);
}

final AsyncNotifierProvider<_Page, String> _page =
    AsyncNotifierProvider<_Page, String>(_Page.new);

final FutureProvider<String> _plain = FutureProvider<String>(
  (Ref ref) => _load(),
);

void main() {
  late ProviderContainer c;

  setUp(() {
    _load = () async => 'first';
    c = ProviderContainer(
      retry: (int _, Object _) => null,
      overrides: [authControllerProvider.overrideWith(_Auth.new)],
    );
    addTearDown(c.dispose);
    c.listen(_page, (_, _) {});
  });

  Future<Object?> refresh() => c.read(_page.notifier).refresh();

  test('a failed refresh keeps the page and hands back the failure', () async {
    await c.read(_page.future);
    _load = () async => throw _down;
    expect(await refresh(), _down);
    expect(c.read(_page), const AsyncData<String>('first'));
  });

  test('"Try again" on an error page shows it is loading', () async {
    _load = () async => throw _down;
    c.invalidate(_page);
    await expectLater(c.read(_page.future), throwsA(_down));

    final Completer<String> answer = Completer<String>();
    _load = () => answer.future;
    final Future<Object?> again = refresh();
    expect(c.read(_page).isLoading, isTrue);
    // What pages read: the old error is not shown while it is asked again.
    expect(c.read(_page).ownError, isNull);
    answer.complete('second');
    expect(await again, isNull);
    expect(c.read(_page).value, 'second');
  });

  test('a session that ended takes the page away', () async {
    await c.read(_page.future);
    _load = () async => throw _signedOut;
    await refresh();
    expect(c.read(_page).error, _signedOut);
  });

  test(
    "an answer for the last customer is not put on the next one's page",
    () async {
      await c.read(_page.future);
      final Completer<String> late = Completer<String>();
      _load = () => late.future;
      final Future<Object?> asked = refresh();
      (c.read(authControllerProvider.notifier) as _Auth).signIn('ben');
      late.complete("Ann's");
      await asked;
      expect(c.read(_page).value, isNot("Ann's"));
    },
  );

  testWidgets('a plain page keeps its content through a failed refresh, but '
      'not for the next customer', (WidgetTester tester) async {
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: c,
        child: MaterialApp(
          home: Consumer(
            builder: (BuildContext context, WidgetRef ref, _) =>
                KeptContent<String>(
                  value: ref.watch(_plain),
                  builder: (_, String? data, Object? error) =>
                      Text(data ?? (error == null ? 'loading' : 'failed')),
                ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('first'), findsOneWidget);

    _load = () async => throw _down;
    c.invalidate(_plain);
    await tester.pumpAndSettle();
    expect(find.text('first'), findsOneWidget);

    (c.read(authControllerProvider.notifier) as _Auth).signIn('ben');
    await tester.pumpAndSettle();
    expect(find.text('first'), findsNothing);
  });

  testWidgets('a failed pull says the page may be out of date', (
    WidgetTester tester,
  ) async {
    late BuildContext page;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (BuildContext context) {
              page = context;
              return const SizedBox();
            },
          ),
        ),
      ),
    );
    await pullToRefresh(page, () async => _down);
    await tester.pump();
    expect(find.textContaining('No connection'), findsOneWidget);
  });
}
