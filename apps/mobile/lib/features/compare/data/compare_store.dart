import 'dart:convert';
import 'dart:developer' as developer;

import 'package:shared_preferences/shared_preferences.dart';

import '../domain/compare_item.dart';

/// Where the compare tray is kept between launches.
///
/// An interface so tests (and anything else that should not touch the
/// platform channel) can swap in [MemoryCompareStore].
abstract class CompareStore {
  Future<List<CompareItem>> load();
  Future<void> save(List<CompareItem> items);
}

/// The device copy, in `SharedPreferences`.
///
/// Not per-customer and not sensitive — it is a shortlist of public catalogue
/// rows — so it deliberately survives sign-out, like a browser's compare tray.
class PrefsCompareStore implements CompareStore {
  static const String _key = 'optex.compare.v1';

  @override
  Future<List<CompareItem>> load() async {
    try {
      final SharedPreferences prefs = await SharedPreferences.getInstance();
      final String? raw = prefs.getString(_key);
      if (raw == null || raw.isEmpty) return const <CompareItem>[];
      final Object? decoded = jsonDecode(raw);
      if (decoded is! List) return const <CompareItem>[];
      return decoded
          .whereType<Map<String, dynamic>>()
          .map(CompareItem.fromJson)
          .where((CompareItem i) => i.id.isNotEmpty && i.slug.isNotEmpty)
          .toList(growable: false);
    } catch (error) {
      // A corrupt or unreadable tray is an empty tray, not a crash.
      developer.log('Compare tray unreadable: $error', name: 'optex.compare');
      return const <CompareItem>[];
    }
  }

  @override
  Future<void> save(List<CompareItem> items) async {
    try {
      final SharedPreferences prefs = await SharedPreferences.getInstance();
      await prefs.setString(
        _key,
        jsonEncode(items.map((CompareItem i) => i.toJson()).toList()),
      );
    } catch (error) {
      developer.log('Compare tray not saved: $error', name: 'optex.compare');
    }
  }
}

/// In-memory store for tests.
class MemoryCompareStore implements CompareStore {
  MemoryCompareStore([List<CompareItem> initial = const <CompareItem>[]])
    : saved = List<CompareItem>.of(initial);

  List<CompareItem> saved;

  @override
  Future<List<CompareItem>> load() async => List<CompareItem>.of(saved);

  @override
  Future<void> save(List<CompareItem> items) async =>
      saved = List<CompareItem>.of(items);
}
