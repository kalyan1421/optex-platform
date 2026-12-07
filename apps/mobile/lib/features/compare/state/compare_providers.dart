import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../catalog/domain/product.dart';
import '../data/compare_store.dart';
import '../domain/compare_item.dart';

/// The most frames the compare table holds. Three side by side is what still
/// reads on a phone; the storefront uses the same cap.
const int kMaxCompare = 3;

final Provider<CompareStore> compareStoreProvider = Provider<CompareStore>(
  (Ref ref) => PrefsCompareStore(),
);

/// What a toggle did, so the caller can say so.
enum CompareToggleResult { added, removed, full }

/// The compare tray: up to [kMaxCompare] frames, persisted on the device.
///
/// Starts empty and fills from the store once it has loaded; any change made
/// before then is merged rather than overwritten, so a tap during the first
/// frame is never lost.
class CompareController extends Notifier<List<CompareItem>> {
  final Completer<void> _loaded = Completer<void>();

  @override
  List<CompareItem> build() {
    _hydrate();
    return const <CompareItem>[];
  }

  Future<void> _hydrate() async {
    final List<CompareItem> stored = await ref
        .read(compareStoreProvider)
        .load();
    if (!ref.mounted) {
      _loaded.complete();
      return;
    }
    final Set<String> have = state.map((CompareItem i) => i.id).toSet();
    state = <CompareItem>[
      ...state,
      ...stored.where((CompareItem i) => !have.contains(i.id)),
    ].take(kMaxCompare).toList(growable: false);
    // A change made while loading was saved without the stored picks.
    if (have.isNotEmpty) await ref.read(compareStoreProvider).save(state);
    _loaded.complete();
  }

  /// Completes once the stored tray has been read. For tests and for screens
  /// that want to avoid flashing an empty state.
  Future<void> ready() => _loaded.future;

  bool contains(String productId) =>
      state.any((CompareItem i) => i.id == productId);

  bool get isFull => state.length >= kMaxCompare;

  /// Adds [product] if it is not there, removes it if it is. Refuses (and
  /// reports [CompareToggleResult.full]) rather than evicting an older pick —
  /// silently dropping a frame the customer chose is worse than asking.
  CompareToggleResult toggle(Product product) =>
      toggleItem(CompareItem.fromProduct(product));

  CompareToggleResult toggleItem(CompareItem item) {
    if (contains(item.id)) {
      remove(item.id);
      return CompareToggleResult.removed;
    }
    if (isFull) return CompareToggleResult.full;
    _set(<CompareItem>[...state, item]);
    return CompareToggleResult.added;
  }

  void remove(String productId) => _set(
    state.where((CompareItem i) => i.id != productId).toList(growable: false),
  );

  void clear() => _set(const <CompareItem>[]);

  void _set(List<CompareItem> next) {
    state = List<CompareItem>.unmodifiable(next);
    ref.read(compareStoreProvider).save(state);
  }
}

final NotifierProvider<CompareController, List<CompareItem>> compareProvider =
    NotifierProvider<CompareController, List<CompareItem>>(
      CompareController.new,
    );

/// Ids in the tray, for cheap `select`s on product cards.
final Provider<Set<String>> compareIdsProvider = Provider<Set<String>>(
  (Ref ref) => ref.watch(compareProvider).map((CompareItem i) => i.id).toSet(),
);
