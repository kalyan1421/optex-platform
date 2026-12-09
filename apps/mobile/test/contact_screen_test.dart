import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/clinical/data/contact_profile_repository.dart';
import 'package:optex_mobile/features/clinical/state/clinical_providers.dart';
import 'package:optex_mobile/features/legal/contact_screen.dart';
import 'package:optex_mobile/features/support/whatsapp.dart';

/// Contact us: quick ways to reach the shop above the form, prefilled from
/// the profile, with no overflow on a 375 × 812 phone.
class _SignedOut extends AuthController {
  @override
  AuthState build() => AuthState.signedOut;
}

Widget _app({String? whatsapp}) => ProviderScope(
  overrides: [
    authControllerProvider.overrideWith(_SignedOut.new),
    contactProfileProvider.overrideWith(
      (Ref ref) async => const ContactProfile(
        fullName: 'Wanjiru Kamau',
        email: 'wanjiru@example.co.ke',
      ),
    ),
    whatsappNumberProvider.overrideWith((Ref ref) async => whatsapp),
  ],
  child: MaterialApp(theme: AppTheme.light, home: const ContactScreen()),
);

void _phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(375 * 3, 812 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

void main() {
  testWidgets('quick contacts, prefilled form, no overflow', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    await tester.pumpWidget(_app(whatsapp: '254700000000'));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.byKey(const Key('contact-whatsapp')), findsOneWidget);
    expect(find.text('FAQs'), findsOneWidget);
    expect(find.text('Wanjiru Kamau'), findsOneWidget);
    expect(tester.takeException(), isNull);

    await tester.scrollUntilVisible(
      find.byKey(const Key('contact-send')),
      300,
      scrollable: find.byType(Scrollable).first,
    );
    expect(tester.takeException(), isNull);
  });

  testWidgets('no WhatsApp card until the shop has set a number', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    await tester.pumpWidget(_app());
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.byKey(const Key('contact-whatsapp')), findsNothing);
    expect(find.text('Visit a branch'), findsOneWidget);
  });
}
