import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/account/ui/widgets/auth_scaffold.dart';
import 'package:optex_mobile/features/ui_kit/ui_kit.dart';

/// The rows of a form page reach a screen reader one by one. They were read
/// out as one block, and a lone tappable row made the whole page a button.
void main() {
  testWidgets('each row of a form page is its own stop', (
    WidgetTester tester,
  ) async {
    final SemanticsHandle handle = tester.ensureSemantics();
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light,
        home: Scaffold(
          body: FormListView(
            children: <Widget>[
              const Text('How we reach you'),
              const SizedBox(height: 8),
              const FormErrorBanner(message: 'Please try again.'),
              ListTile(title: const Text('Delete account'), onTap: () {}),
            ],
          ),
        ),
      ),
    );

    expect(
      tester.getSemantics(find.text('How we reach you')),
      matchesSemantics(label: 'How we reach you'),
    );
    expect(
      tester.getSemantics(find.text('Please try again.')),
      matchesSemantics(label: 'Please try again.', isLiveRegion: true),
    );
    expect(
      tester.getSemantics(find.text('Delete account')).label,
      'Delete account',
    );
    handle.dispose();
  });
}
