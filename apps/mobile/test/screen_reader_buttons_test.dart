import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// `excludeSemantics: true` hides everything below it from TalkBack and
/// VoiceOver, the tap included. A button that uses it must therefore name its
/// `onTap` again on the [Semantics] itself, or it is read out but cannot be
/// pressed. Fourteen buttons were like that, booking days and hearts included.
void main() {
  test('every button that hides its contents still carries its tap', () {
    final List<String> dead = <String>[];
    final Iterable<File> sources = Directory('lib')
        .listSync(recursive: true)
        .whereType<File>()
        .where((File f) => f.path.endsWith('.dart'));
    for (final File file in sources) {
      final String text = file.readAsStringSync();
      for (final RegExpMatch m in RegExp(
        r'\bSemantics\((.*?)\bchild:',
        dotAll: true,
      ).allMatches(text)) {
        final String args = m.group(1)!;
        if (args.contains('button: true') &&
            args.contains('excludeSemantics: true') &&
            !args.contains('onTap:')) {
          final int line = '\n'.allMatches(text.substring(0, m.start)).length;
          dead.add('${file.path}:${line + 1}');
        }
      }
    }
    expect(dead, isEmpty);
  });
}
