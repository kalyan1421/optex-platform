import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/auth/auth_models.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/account/domain/profile.dart';
import 'package:optex_mobile/features/account/state/account_providers.dart';
import 'package:optex_mobile/features/account/state/app_version.dart';
import 'package:optex_mobile/features/account/ui/account_hub_screen.dart';
import 'package:optex_mobile/features/engagement/state/notifications_providers.dart';
import 'package:optex_mobile/features/support/whatsapp.dart';

/// S21: the account hub, signed in and signed out, on a 375 × 812 phone.
class _SignedIn extends AuthController {
  @override
  AuthState build() => const AuthState(
    status: AuthStatus.authenticated,
    user: AuthUser(
      id: 'u1',
      email: 'wanjiru.kamau.longname@example.co.ke',
      fullName: 'Wanjiru Kamau',
    ),
  );
}

class _SignedOut extends AuthController {
  @override
  AuthState build() => AuthState.signedOut;
}

class _Profile extends ProfileController {
  @override
  Future<MeProfile> build() async => const MeProfile(
    id: 'u1',
    email: 'wanjiru.kamau.longname@example.co.ke',
    fullName: 'Wanjiru Njeri Kamau-Otieno Wambui',
    phone: '+254 700 000 001',
    hasProfile: true,
  );
}

class _Unread extends UnreadCountController {
  @override
  Future<int> build() async => 3;
}

Widget _app({required bool signedIn}) => ProviderScope(
  overrides: [
    authControllerProvider.overrideWith(
      signedIn ? _SignedIn.new : _SignedOut.new,
    ),
    profileProvider.overrideWith(_Profile.new),
    unreadCountProvider.overrideWith(_Unread.new),
    whatsappNumberProvider.overrideWith((Ref ref) async => '254700000000'),
    appVersionProvider.overrideWith((Ref ref) async => 'Version 2.0.0 (40)'),
  ],
  child: MaterialApp(theme: AppTheme.light, home: const AccountHubScreen()),
);

void _phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(375 * 3, 812 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

Future<void> _scrollThrough(WidgetTester tester) async {
  for (int i = 0; i < 8; i++) {
    await tester.drag(find.byType(ListView).first, const Offset(0, -400));
    await tester.pump(const Duration(milliseconds: 300));
    expect(tester.takeException(), isNull);
  }
}

void main() {
  testWidgets('signed in: profile card, six shortcuts, groups, version', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    await tester.pumpWidget(_app(signedIn: true));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.byKey(const Key('account-profile-card')), findsOneWidget);
    expect(find.text('Wanjiru Njeri Kamau-Otieno Wambui'), findsOneWidget);
    expect(find.text('+254 700 000 001'), findsOneWidget);
    for (final String label in <String>[
      'orders',
      'wishlist',
      'prescriptions',
      'appointments',
      'addresses',
      'notifications',
    ]) {
      expect(find.byKey(Key('account-quick-$label')), findsOneWidget);
    }
    expect(find.text('3'), findsOneWidget, reason: 'unread badge');
    expect(find.byKey(const Key('account-sign-in-card')), findsNothing);
    expect(tester.takeException(), isNull);

    await tester.scrollUntilVisible(find.text('Your eyes'), 300);
    await tester.scrollUntilVisible(
      find.byKey(const Key('account-whatsapp')),
      300,
    );
    await tester.scrollUntilVisible(
      find.byKey(const Key('account-sign-out')),
      300,
    );
    expect(find.byKey(const Key('account-delete')), findsOneWidget);
    await tester.scrollUntilVisible(
      find.byKey(const Key('account-version')),
      300,
    );
    expect(find.text('Version 2.0.0 (40)'), findsOneWidget);
    await _scrollThrough(tester);
  });

  testWidgets('sign out asks first in a sheet', (WidgetTester tester) async {
    _phone(tester);
    await tester.pumpWidget(_app(signedIn: true));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    await tester.scrollUntilVisible(
      find.byKey(const Key('account-sign-out')),
      300,
    );
    await tester.tap(find.byKey(const Key('account-sign-out')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.text('Sign out?'), findsOneWidget);
    expect(find.text('Stay signed in'), findsOneWidget);
  });

  testWidgets('signed out: a sign-in card instead of personal sections', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    await tester.pumpWidget(_app(signedIn: false));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.byKey(const Key('account-sign-in-card')), findsOneWidget);
    expect(find.byKey(const Key('account-sign-in')), findsOneWidget);
    expect(find.byKey(const Key('account-profile-card')), findsNothing);
    expect(find.byKey(const Key('account-quick-orders')), findsNothing);
    expect(find.text('Your eyes'), findsNothing);
    expect(find.text('Help'), findsOneWidget);
    expect(tester.takeException(), isNull);

    await tester.scrollUntilVisible(find.text('About'), 300);
    expect(find.byKey(const Key('account-sign-out')), findsNothing);
    await _scrollThrough(tester);
  });
}
