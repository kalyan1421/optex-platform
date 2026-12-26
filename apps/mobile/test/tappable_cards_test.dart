import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/ui_kit/ui_kit.dart';

void main() {
  testWidgets('a tappable card is read out as one button', (t) async {
    final SemanticsHandle handle = t.ensureSemantics();
    await t.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ButtonInk(onTap: () {}, child: const Text('Edit address')),
        ),
      ),
    );
    expect(
      t.getSemantics(find.text('Edit address')),
      matchesSemantics(
        label: 'Edit address',
        isButton: true,
        hasTapAction: true,
        hasFocusAction: true,
        isFocusable: true,
      ),
    );
    handle.dispose();
  });

  /// A plain `InkWell` is read out as text; `ButtonInk` says it is a button.
  test('nothing tappable is announced as plain text', () {
    final List<String> silent = <String>[];
    for (final File file
        in Directory('lib')
            .listSync(recursive: true)
            .whereType<File>()
            .where((File f) => f.path.endsWith('.dart'))) {
      final List<String> lines = file.readAsLinesSync();
      for (int i = 0; i < lines.length; i++) {
        if (!RegExp(r'\bInkWell\(').hasMatch(lines[i])) continue;
        final int from = i < 14 ? 0 : i - 14;
        final int to = i + 14 > lines.length ? lines.length : i + 14;
        if (!lines.sublist(from, to).join('\n').contains('button:')) {
          silent.add('${file.path}:${i + 1}');
        }
      }
    }
    expect(silent, isEmpty);
  });
}
