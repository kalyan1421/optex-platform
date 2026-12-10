import 'dart:convert';
import 'dart:developer' as developer;

import 'package:shared_preferences/shared_preferences.dart';

/// Where the search screen's recent terms are kept between launches.
///
/// An interface so tests can swap in [MemoryRecentSearchesStore] instead of
/// touching the platform channel.
abstract class RecentSearchesStore {
  Future<List<String>> load();
  Future<void> save(List<String> terms);
}

/// The device copy, in `SharedPreferences`.
///
/// Device-local, like the compare tray: it survives sign-out, and account
/// deletion wipes it with the rest of the app's preferences
/// (`clearLocalAppData`). The screen offers a Clear button.
class PrefsRecentSearchesStore implements RecentSearchesStore {
  static const String _key = 'optex.recentSearches.v1';

  @override
  Future<List<String>> load() async {
    try {
      final SharedPreferences prefs = await SharedPreferences.getInstance();
      final String? raw = prefs.getString(_key);
      if (raw == null || raw.isEmpty) return const <String>[];
      final Object? decoded = jsonDecode(raw);
      if (decoded is! List) return const <String>[];
      return decoded
          .whereType<String>()
          .map((String s) => s.trim())
          .where((String s) => s.isNotEmpty)
          .toList(growable: false);
    } catch (error) {
      // An unreadable list is an empty list, not a crash.
      developer.log('Recent searches unreadable: $error', name: 'optex.search');
      return const <String>[];
    }
  }

  @override
  Future<void> save(List<String> terms) async {
    try {
      final SharedPreferences prefs = await SharedPreferences.getInstance();
      await prefs.setString(_key, jsonEncode(terms));
    } catch (error) {
      developer.log('Recent searches not saved: $error', name: 'optex.search');
    }
  }
}

/// In-memory store for tests.
class MemoryRecentSearchesStore implements RecentSearchesStore {
  MemoryRecentSearchesStore([List<String> initial = const <String>[]])
    : saved = List<String>.of(initial);

  List<String> saved;

  @override
  Future<List<String>> load() async => List<String>.of(saved);

  @override
  Future<void> save(List<String> terms) async => saved = List<String>.of(terms);
}
