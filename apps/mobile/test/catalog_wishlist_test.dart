import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/features/account/data/wishlist_repository.dart';
import 'package:optex_mobile/features/account/domain/wishlist_item.dart';
import 'package:optex_mobile/features/account/state/wishlist_providers.dart';

/// The wishlist heart (catalog cards and the product page).
///
/// It is optimistic — the icon flips before the request — so the property worth
/// pinning is the rollback: a refused save must not leave a heart lit for a
/// product that is not on the server's list, and vice versa.
class _FakeWishlistRepo extends Fake implements WishlistRepository {
  _FakeWishlistRepo(this.saved);

  final Set<String> saved;
  int listCalls = 0;
  Completer<void>? gate;
  bool fail = false;

  @override
  Future<List<WishlistItem>> list() async {
    listCalls++;
    return <WishlistItem>[
      for (final String id in saved)
        WishlistItem.fromJson(<String, dynamic>{
          'productId': id,
          'addedAt': '2026-12-01T00:00:00Z',
          'product': <String, dynamic>{'id': id, 'name': 'Frame $id'},
        }),
    ];
  }

  Future<void> _maybeFail() async {
    if (gate != null) await gate!.future;
    if (fail) {
      throw const ApiException(message: 'Could not save', statusCode: 500);
    }
  }

  @override
  Future<void> add(String productId) async {
    await _maybeFail();
    saved.add(productId);
  }

  @override
  Future<void> remove(String productId) async {
    await _maybeFail();
    saved.remove(productId);
  }
}

class _SignedIn extends AuthController {
  @override
  AuthState build() => const AuthState(status: AuthStatus.authenticated);
}

class _SignedOut extends AuthController {
  @override
  AuthState build() => AuthState.signedOut;
}

ProviderContainer _container(_FakeWishlistRepo repo, {bool signedIn = true}) =>
    ProviderContainer(
      overrides: [
        wishlistRepositoryProvider.overrideWithValue(repo),
        authControllerProvider.overrideWith(
          signedIn ? _SignedIn.new : _SignedOut.new,
        ),
      ],
    );

void main() {
  test('save flips the heart before the request lands', () async {
    final _FakeWishlistRepo repo = _FakeWishlistRepo(<String>{});
    final ProviderContainer c = _container(repo);
    addTearDown(c.dispose);
    await c.read(wishlistProvider.future);

    repo.gate = Completer<void>();
    final Future<bool> pending = c
        .read(wishlistProvider.notifier)
        .toggle('p1');
    expect(c.read(wishlistIdsProvider), contains('p1'));

    repo.gate!.complete();
    expect(await pending, isTrue);
    expect(repo.saved, contains('p1'));
    expect(c.read(wishlistIdsProvider), contains('p1'));
  });

  test('a refused save rolls the heart back and rethrows', () async {
    final _FakeWishlistRepo repo = _FakeWishlistRepo(<String>{})..fail = true;
    final ProviderContainer c = _container(repo);
    addTearDown(c.dispose);
    await c.read(wishlistProvider.future);

    await expectLater(
      c.read(wishlistProvider.notifier).toggle('p1'),
      throwsA(isA<ApiException>()),
    );
    expect(c.read(wishlistIdsProvider), isNot(contains('p1')));
  });

  test('a refused removal puts the product back', () async {
    final _FakeWishlistRepo repo = _FakeWishlistRepo(<String>{'p1'});
    final ProviderContainer c = _container(repo);
    addTearDown(c.dispose);
    await c.read(wishlistProvider.future);
    expect(c.read(wishlistIdsProvider), contains('p1'));

    repo.fail = true;
    await expectLater(
      c.read(wishlistProvider.notifier).toggle('p1'),
      throwsA(isA<ApiException>()),
    );
    expect(c.read(wishlistIdsProvider), contains('p1'));
  });

  test('signed out: no wishlist request is made at all', () async {
    final _FakeWishlistRepo repo = _FakeWishlistRepo(<String>{'p1'});
    final ProviderContainer c = _container(repo, signedIn: false);
    addTearDown(c.dispose);

    expect(c.read(wishlistIdsProvider), isEmpty);
    expect(await c.read(wishlistProvider.future), isEmpty);
    expect(repo.listCalls, 0);
  });
}
