/// The parts of an address worth showing, in order: blanks dropped, and a
/// county that only repeats the town left out ("Nairobi, Nairobi").
List<String> addressParts(Iterable<String?> parts) {
  final List<String> shown = <String>[];
  for (final String? part in parts) {
    final String text = part?.trim() ?? '';
    if (text.isEmpty) continue;
    if (shown.isNotEmpty && shown.last.toLowerCase() == text.toLowerCase()) {
      continue;
    }
    shown.add(text);
  }
  return shown;
}
