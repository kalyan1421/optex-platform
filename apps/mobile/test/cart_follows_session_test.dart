import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/auth/auth_models.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/features/commerce/data/cart_repository.dart';
import 'package:optex_mobile/features/commerce/domain/cart.dart';
import 'package:optex_mobile/features/commerce/state/cart_providers.dart';

/// The cart (and the tab badge) belongs to whoever is signed in. Found on the
/// simulator: after deleting an account the Cart tab still showed "1".
class _FakeCartRepo extends Fake implements CartRepository {
  int fetches = 0;

  @override
  Future<Cart> fetch() async {
    fetches++;
    return const Cart(
      cartId: 'c1',
      lines: <CartLine>[],
      itemCount: 2,
      subtotalKes: 7000,
      discountKes: 0,
      vatKes: 1120,
      totalKes: 8120,
    );
  }
}

class _Auth extends AuthController {
  @override
  AuthState build() => const AuthState(
    status: AuthStatus.authenticated,
    user: AuthUser(id: 'u1'),
  );

  void set(AuthState next) => state = next;
}

void main() {
  late _FakeCartRepo repo;
  late ProviderContainer c;

  setUp(() {
    repo = _FakeCartRepo();
    c = ProviderContainer(
      overrides: [
        cartRepositoryProvider.overrideWithValue(repo),
        authControllerProvider.overrideWith(_Auth.new),
      ],
    );
    addTearDown(c.dispose);
  });

  _Auth auth() => c.read(authControllerProvider.notifier) as _Auth;

  test('signed in: the badge counts the server cart', () async {
    await c.read(cartControllerProvider.future);
    expect(c.read(cartItemCountProvider), 2);
    expect(repo.fetches, 1);
  });

  test('signing out empties the badge without asking the server', () async {
    c.listen(cartItemCountProvider, (_, _) {});
    await c.read(cartControllerProvider.future);

    auth().set(AuthState.signedOut);
    await c.read(cartControllerProvider.future);

    expect(c.read(cartItemCountProvider), 0);
    expect(repo.fetches, 1);
  });

  test('switching account refetches the cart', () async {
    c.listen(cartItemCountProvider, (_, _) {});
    await c.read(cartControllerProvider.future);

    auth().set(
      const AuthState(
        status: AuthStatus.authenticated,
        user: AuthUser(id: 'u2'),
      ),
    );
    await c.read(cartControllerProvider.future);

    expect(repo.fetches, 2);
  });
}
