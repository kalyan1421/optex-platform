import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/recent_searches_store.dart';

/// How many recent terms the search screen keeps. Two rows of chips.
const int kMaxRecentSearches = 8;

/// Shorter terms are half-typed words, not searches worth offering again.
const int kMinRecentSearchLength = 2;

final Provider<RecentSearchesStore> recentSearchesStoreProvider =
    Provider<RecentSearchesStore>((Ref ref) => PrefsRecentSearchesStore());

/// The search screen's recent terms, newest first, kept on the device.
///
/// Starts empty and fills from the store once it has loaded. A term added
/// before then is kept in front of the stored ones rather than overwritten.
class RecentSearches extends Notifier<List<String>> {
  @override
  List<String> build() {
    _hydrate();
    return const <String>[];
  }

  Future<void> _hydrate() async {
    final List<String> stored = await ref
        .read(recentSearchesStoreProvider)
        .load();
    if (!ref.mounted) return;
    final List<String> merged = _dedupe(<String>[...state, ...stored]);
    final bool changedWhileLoading = state.isNotEmpty;
    state = merged;
    if (changedWhileLoading) {
      await ref.read(recentSearchesStoreProvider).save(state);
    }
  }

  /// Puts [term] first. Repeats (in any letter case) move to the front
  /// instead of appearing twice; the oldest falls off past the cap.
  ///
  /// Ignored once the provider is gone: the search screen records its last
  /// term just after it closes, which can land after the whole app (or a
  /// test) has torn its providers down.
  void add(String term) {
    if (!ref.mounted) return;
    final String t = term.trim();
    if (t.length < kMinRecentSearchLength) return;
    _set(_dedupe(<String>[t, ...state]));
  }

  void remove(String term) => _set(
    state
        .where((String s) => s.toLowerCase() != term.trim().toLowerCase())
        .toList(growable: false),
  );

  void clear() => _set(const <String>[]);

  void _set(List<String> next) {
    state = List<String>.unmodifiable(next);
    ref.read(recentSearchesStoreProvider).save(state);
  }

  static List<String> _dedupe(List<String> terms) {
    final Set<String> seen = <String>{};
    final List<String> out = <String>[];
    for (final String t in terms) {
      if (seen.add(t.toLowerCase())) out.add(t);
      if (out.length == kMaxRecentSearches) break;
    }
    return List<String>.unmodifiable(out);
  }
}

final NotifierProvider<RecentSearches, List<String>> recentSearchesProvider =
    NotifierProvider<RecentSearches, List<String>>(RecentSearches.new);
