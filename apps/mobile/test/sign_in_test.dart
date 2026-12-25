import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:optex_mobile/core/auth/auth_models.dart';
import 'package:optex_mobile/core/auth/auth_repository.dart';
import 'package:optex_mobile/core/auth/session_manager.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/core/router/app_router.dart';
import 'package:optex_mobile/core/router/routes.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/core/widgets/app_messenger.dart';
import 'package:optex_mobile/features/account/ui/login_screen.dart';
import 'package:optex_mobile/features/account/ui/signup_screen.dart';

import 'support/catalog_fakes.dart';

/// Signing in through the app's real router.
///
/// Every sign-in link in the app *pushes* the login screen over the page the
/// customer is on, and go_router's `redirect` never looks at a pushed page. So
/// a correct password used to sign the customer in and leave them on the login
/// screen, with nothing on it to say so.
class _Repo extends Fake implements AuthRepository {
  _Repo({this.answer});

  /// What `login` and `signup` do. Defaults to a good session.
  final Future<AuthResult> Function()? answer;

  static const AuthResult good = AuthResult(
    user: AuthUser(id: 'u1', email: 'w@example.test', fullName: 'Wanjiru K'),
    session: AuthSession(accessToken: 'a', refreshToken: 'r', expiresIn: 3600),
  );

  @override
  Future<AuthResult> login({required String email, required String password}) =>
      answer?.call() ?? Future<AuthResult>.value(good);

  @override
  Future<AuthResult> signup({
    required String email,
    required String password,
    required String fullName,
  }) => answer?.call() ?? Future<AuthResult>.value(good);

  @override
  Future<AuthUser> me() async => good.user;
}

class _Session extends Fake implements SessionManager {
  bool _has = false;

  @override
  bool get hasSession => _has;
  @override
  String? get accessToken => _has ? 'a' : null;
  @override
  Future<bool> restore() async => _has;
  @override
  Future<void> adopt(AuthSession session) async => _has = true;
  @override
  Future<void> clear() async => _has = false;
}

void main() {
  late ProviderContainer container;

  Future<GoRouter> open(
    WidgetTester tester, {
    Future<AuthResult> Function()? answer,
  }) async {
    usePhoneSize(tester);
    container = ProviderContainer(
      // No background retries: account data has no server in this test.
      retry: (_, _) => null,
      overrides: <dynamic>[
        ...catalogOverrides(FakeCatalogRepository(), realAuth: true),
        authRepositoryProvider.overrideWithValue(_Repo(answer: answer)),
        sessionManagerProvider.overrideWithValue(_Session()),
      ].cast(),
    );
    addTearDown(container.dispose);
    await container.read(authControllerProvider.notifier).restore();
    final GoRouter router = container.read(routerProvider);
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp.router(
          theme: AppTheme.light,
          scaffoldMessengerKey: appMessengerKey,
          routerConfig: router,
        ),
      ),
    );
    await settle(tester);
    return router;
  }

  /// Lets the "Signed in as…" note time out, so no timer outlives the test.
  Future<void> letNoteGo(WidgetTester tester) async {
    await tester.pump(const Duration(seconds: 4));
    await settle(tester);
  }

  Future<void> signIn(WidgetTester tester) async {
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Email'),
      'w@example.test',
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Password'),
      'a-password',
    );
    await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
    await tester.pump();
  }

  testWidgets('from a page: signing in returns to that page', (
    WidgetTester tester,
  ) async {
    final GoRouter router = await open(tester);
    unawaited(router.push(Routes.login));
    await settle(tester);
    expect(find.byType(LoginScreen), findsOneWidget);

    await signIn(tester);
    await settle(tester);

    expect(container.read(authControllerProvider).isAuthenticated, isTrue);
    expect(find.byType(LoginScreen), findsNothing);
    expect(router.state.uri.toString(), Routes.home);
    expect(find.text('Signed in as Wanjiru'), findsOneWidget);
    await letNoteGo(tester);
  });

  testWidgets('stopped on the way to a page: signing in opens that page', (
    WidgetTester tester,
  ) async {
    final GoRouter router = await open(tester);
    unawaited(router.push(Routes.profile));
    await settle(tester);
    expect(find.byType(LoginScreen), findsOneWidget);

    await signIn(tester);
    await settle(tester);

    expect(find.byType(LoginScreen), findsNothing);
    expect(router.state.uri.toString(), Routes.profile);
    // Home is still underneath, so back works.
    expect(router.canPop(), isTrue);
    await letNoteGo(tester);
  });

  testWidgets('a tab that needs an account opens after signing in', (
    WidgetTester tester,
  ) async {
    final GoRouter router = await open(tester);
    router.go(Routes.orders);
    await settle(tester);
    expect(find.byType(LoginScreen), findsOneWidget);

    await signIn(tester);
    await settle(tester);

    expect(find.byType(LoginScreen), findsNothing);
    expect(router.state.uri.toString(), Routes.orders);
    await letNoteGo(tester);
  });

  testWidgets('an address with a percent sign survives the detour', (
    WidgetTester tester,
  ) async {
    final GoRouter router = await open(tester);
    const String target = '/orders?note=50%25';
    router.go(target);
    await settle(tester);

    await signIn(tester);
    await settle(tester);

    expect(tester.takeException(), isNull);
    expect(router.state.uri.toString(), target);
    await letNoteGo(tester);
  });

  testWidgets('sign-up opened from login closes both pages', (
    WidgetTester tester,
  ) async {
    final GoRouter router = await open(tester);
    unawaited(router.push(Routes.login));
    await settle(tester);
    await tester.ensureVisible(find.text('Create an account'));
    await tester.tap(find.text('Create an account'));
    await settle(tester);
    expect(find.byType(SignupScreen), findsOneWidget);

    Future<void> fill(String label, String value) =>
        tester.enterText(find.widgetWithText(TextFormField, label), value);
    await fill('Full name', 'Wanjiru Kamau');
    await fill('Email', 'w@example.test');
    await fill('Password', 'a-password');
    await fill('Confirm password', 'a-password');
    final Finder create = find.widgetWithText(FilledButton, 'Create account');
    await tester.ensureVisible(create);
    await tester.tap(create);
    await settle(tester);

    expect(find.byType(SignupScreen), findsNothing);
    expect(find.byType(LoginScreen), findsNothing);
    expect(router.state.uri.toString(), Routes.home);
    await letNoteGo(tester);
  });

  testWidgets('while it works, the button says so in full colour', (
    WidgetTester tester,
  ) async {
    final Completer<AuthResult> server = Completer<AuthResult>();
    final GoRouter router = await open(tester, answer: () => server.future);
    unawaited(router.push(Routes.login));
    await settle(tester);

    await signIn(tester);
    await tester.pump(const Duration(milliseconds: 300));

    final Finder button = find.ancestor(
      of: find.text('Signing in…'),
      matching: find.byType(FilledButton),
    );
    expect(button, findsOneWidget);
    final Color navy = AppTheme.light.colorScheme.primary;
    final Material face = tester.widget<Material>(
      find.descendant(of: button, matching: find.byType(Material)).first,
    );
    expect(face.color, navy);
    final CircularProgressIndicator spinner = tester
        .widget<CircularProgressIndicator>(
          find.descendant(
            of: button,
            matching: find.byType(CircularProgressIndicator),
          ),
        );
    expect(spinner.color, AppTheme.light.colorScheme.onPrimary);

    server.complete(_Repo.good);
    await settle(tester);
    expect(find.byType(LoginScreen), findsNothing);
    await letNoteGo(tester);
  });

  for (final (String what, Object error, String shown)
      in <(String, Object, String)>[
        (
          'a wrong password',
          const ApiException(
            message: 'Invalid login credentials',
            statusCode: 401,
          ),
          'That email and password do not match. Check both and try '
              'again, or reset your password.',
        ),
        ('an unplanned fault', StateError('boom'), ApiException.generic),
      ]) {
    testWidgets('$what is shown on the form', (WidgetTester tester) async {
      final GoRouter router = await open(
        tester,
        answer: () => Future<AuthResult>.error(error),
      );
      unawaited(router.push(Routes.login));
      await settle(tester);

      await signIn(tester);
      await settle(tester);

      expect(find.byType(LoginScreen), findsOneWidget);
      expect(find.text(shown), findsOneWidget);
      // Ready for another try.
      expect(find.widgetWithText(FilledButton, 'Sign in'), findsOneWidget);
    });
  }

  testWidgets('an unconfirmed address is explained', (
    WidgetTester tester,
  ) async {
    final GoRouter router = await open(
      tester,
      answer: () async => const AuthResult(user: AuthUser(id: 'u1')),
    );
    unawaited(router.push(Routes.login));
    await settle(tester);

    await signIn(tester);
    await settle(tester);

    expect(find.textContaining('confirmation link'), findsOneWidget);
    await letNoteGo(tester);
  });
}
