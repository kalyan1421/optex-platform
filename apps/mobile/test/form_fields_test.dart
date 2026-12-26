import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/account/ui/signup_screen.dart';

/// How the fields of a form behave while they are being filled in.
void main() {
  Future<void> open(WidgetTester tester) async {
    tester.view.physicalSize = const Size(375, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(theme: AppTheme.light, home: const SignupScreen()),
      ),
    );
    await tester.pump(const Duration(seconds: 1));
  }

  Finder field(String label) => find.widgetWithText(TextFormField, label);

  testWidgets('a red note goes as soon as the field is put right', (
    WidgetTester tester,
  ) async {
    await open(tester);
    await tester.tap(find.widgetWithText(FilledButton, 'Create account'));
    await tester.pump(const Duration(seconds: 1));
    final Finder note = find.text('Enter your email address');
    expect(note, findsOneWidget);

    await tester.enterText(field('Email'), 'w@example.test');
    await tester.pump(const Duration(seconds: 1));
    expect(note, findsNothing);
    // The others still need an answer.
    expect(find.text('Re-enter your password'), findsOneWidget);
  });

  testWidgets('nothing is marked wrong before it has been checked', (
    WidgetTester tester,
  ) async {
    await open(tester);
    await tester.enterText(field('Email'), 'w');
    await tester.pump(const Duration(seconds: 1));
    expect(
      tester.state<FormFieldState<String>>(field('Email')).hasError,
      isFalse,
    );
  });

  testWidgets('Next on the password goes on to the second password', (
    WidgetTester tester,
  ) async {
    await open(tester);
    await tester.showKeyboard(field('Password'));
    await tester.testTextInput.receiveAction(TextInputAction.next);
    await tester.pump();
    final EditableText confirm = tester.widget<EditableText>(
      find.descendant(
        of: field('Confirm password'),
        matching: find.byType(EditableText),
      ),
    );
    expect(confirm.focusNode.hasFocus, isTrue);
  });
}
