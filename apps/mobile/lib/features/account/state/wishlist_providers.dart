import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers.dart';
import '../data/wishlist_repository.dart';
import '../domain/wishlist_item.dart';

final Provider<WishlistRepository> wishlistRepositoryProvider =
    Provider<WishlistRepository>(
      (Ref ref) => WishlistRepository(ref.watch(apiClientProvider)),
    );

/// The signed-in customer's saved products, most recently saved first.
///
/// Rebuilds when the sign-in state changes, so a customer who signs out and
/// another who signs in on the same handset never see each other's list. While
/// signed out it is simply empty — the endpoint requires a session.
class WishlistController extends AsyncNotifier<List<WishlistItem>> {
  WishlistRepository get _repo => ref.read(wishlistRepositoryProvider);

  @override
  Future<List<WishlistItem>> build() async {
    watchCustomer(ref, wishlistProvider);
    final bool signedIn = ref.watch(
      authControllerProvider.select((AuthState s) => s.isAuthenticated),
    );
    if (!signedIn) return const <WishlistItem>[];
    return _repo.list();
  }

  Future<void> refresh() async {
    // A list already on screen stays there meanwhile.
    if (state.ownValue == null) {
      state = const AsyncValue<List<WishlistItem>>.loading();
    }
    state = await AsyncValue.guard(_repo.list);
  }

  /// Removes optimistically and restores the previous list if the call fails.
  ///
  /// The row is dropped from state before the request so the tap feels
  /// instant; because the endpoint is idempotent, an undo is just an `add`
  /// with no bookkeeping.
  Future<void> remove(String productId) async {
    final List<WishlistItem>? previous = state.ownValue;
    if (previous == null) return;

    state = AsyncValue<List<WishlistItem>>.data(
      previous.where((WishlistItem i) => i.productId != productId).toList(),
    );

    try {
      await _repo.remove(productId);
    } catch (_) {
      state = AsyncValue<List<WishlistItem>>.data(previous);
      rethrow;
    }
  }

  /// Re-saves a product. Used by the undo action, and safe to call for one
  /// that is already saved.
  Future<void> add(String productId) async {
    await _repo.add(productId);
    state = AsyncValue<List<WishlistItem>>.data(await _repo.list());
  }

  /// Saves or un-saves [productId], optimistically.
  ///
  /// State flips before the request so the heart responds instantly; on any
  /// failure the previous list is restored and the error rethrown for the
  /// caller to report. [preview] fills the optimistic row so the wishlist
  /// screen can render it before the server's copy arrives. Returns whether
  /// the product is saved afterwards.
  Future<bool> toggle(String productId, {WishlistProduct? preview}) async {
    // Still loading (a tap right after opening the app): wait for the real
    // list. Guessing "empty" would show a wishlist of one, and would save again
    // a frame the customer meant to remove.
    if (state.ownValue == null && state.isLoading) {
      try {
        await future;
      } catch (_) {
        // Could not be read. The save itself may still go through.
      }
    }
    final bool known = state.ownValue != null;
    final List<WishlistItem> previous =
        state.ownValue ?? const <WishlistItem>[];
    final bool saved = previous.any(
      (WishlistItem i) => i.productId == productId,
    );

    if (saved) {
      state = AsyncValue<List<WishlistItem>>.data(
        previous.where((WishlistItem i) => i.productId != productId).toList(),
      );
    } else {
      state = AsyncValue<List<WishlistItem>>.data(<WishlistItem>[
        WishlistItem(
          productId: productId,
          addedAt: DateTime.now(),
          product:
              preview ??
              WishlistProduct(
                id: productId,
                slug: '',
                name: 'Product',
                priceKes: 0,
                isActive: true,
              ),
        ),
        ...previous,
      ]);
    }

    try {
      if (saved) {
        await _repo.remove(productId);
      } else {
        await _repo.add(productId);
      }
    } catch (_) {
      if (ref.mounted) {
        state = AsyncValue<List<WishlistItem>>.data(previous);
        // Not "an empty wishlist": we never had the list.
        if (!known) ref.invalidateSelf();
      }
      rethrow;
    }
    // The list never loaded, so all we hold is this one row. Read it again.
    if (!known && ref.mounted) ref.invalidateSelf();
    return !saved;
  }
}

final AsyncNotifierProvider<WishlistController, List<WishlistItem>>
wishlistProvider =
    AsyncNotifierProvider<WishlistController, List<WishlistItem>>(
      WishlistController.new,
    );

/// Product ids on the wishlist, for the hearts on cards and the product page.
///
/// One set shared by every heart, so a grid of twenty cards costs one
/// `GET /wishlist`, not twenty lookups. Empty while signed out — and in that
/// case the wishlist endpoint is never called at all.
final Provider<Set<String>> wishlistIdsProvider = Provider<Set<String>>((
  Ref ref,
) {
  if (!ref.watch(authControllerProvider).isAuthenticated) {
    return const <String>{};
  }
  final List<WishlistItem> items =
      ref.watch(wishlistProvider).ownValue ?? const <WishlistItem>[];
  return <String>{for (final WishlistItem i in items) i.productId};
});
