import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/auth/auth_models.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/account/data/wishlist_repository.dart';
import 'package:optex_mobile/features/account/domain/wishlist_item.dart';
import 'package:optex_mobile/features/account/state/wishlist_providers.dart';
import 'package:optex_mobile/features/account/ui/wishlist_screen.dart';
import 'package:optex_mobile/features/catalog/state/add_to_cart.dart';
import 'package:optex_mobile/features/commerce/state/cart_providers.dart';

/// The wishlist grid: move to bag, remove, the empty state, and no overflow
/// on a 375 × 812 phone.
class _Repo extends Fake implements WishlistRepository {
  _Repo(this.rows);

  final List<Map<String, dynamic>> rows;

  @override
  Future<List<WishlistItem>> list() async =>
      rows.map(WishlistItem.fromJson).toList();

  @override
  Future<void> add(String productId) async {}

  @override
  Future<void> remove(String productId) async =>
      rows.removeWhere((Map<String, dynamic> r) => r['productId'] == productId);
}

class _SignedIn extends AuthController {
  @override
  AuthState build() => const AuthState(
    status: AuthStatus.authenticated,
    user: AuthUser(id: 'u1'),
  );
}

Map<String, dynamic> _row(String id, {bool active = true}) => <String, dynamic>{
  'productId': id,
  'addedAt': '2026-12-01T00:00:00Z',
  'product': <String, dynamic>{
    'id': id,
    'slug': 'frame-$id',
    'name': 'Nairobi Classic Rectangle Frame in Matte Black Acetate $id',
    'brand': 'Optex Signature Collection',
    'priceKes': 3500,
    'isActive': active,
  },
};

Widget _app(_Repo repo, {AddToCartHandler? handler}) => ProviderScope(
  overrides: [
    wishlistRepositoryProvider.overrideWithValue(repo),
    authControllerProvider.overrideWith(_SignedIn.new),
    cartItemCountProvider.overrideWithValue(2),
    addToCartHandlerProvider.overrideWithValue(handler),
  ],
  child: MaterialApp(theme: AppTheme.light, home: const WishlistScreen()),
);

void _phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(375 * 3, 812 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

void main() {
  testWidgets('a grid of saved frames with no overflow at 375 wide', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    await tester.pumpWidget(
      _app(
        _Repo(<Map<String, dynamic>>[
          _row('a'),
          _row('b', active: false),
          _row('c'),
        ]),
        handler: (AddToCartIntent _) async {},
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.text('Wishlist (3)'), findsOneWidget);
    expect(find.byType(GridView), findsOneWidget);
    expect(
      find.byKey(const ValueKey<String>('wishlist-move-a')),
      findsOneWidget,
    );
    expect(find.text('No longer available'), findsOneWidget);
    expect(find.byKey(const ValueKey<String>('wishlist-move-b')), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('move to bag adds the frame alone and takes it off the list', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    final List<AddToCartIntent> added = <AddToCartIntent>[];
    await tester.pumpWidget(
      _app(
        _Repo(<Map<String, dynamic>>[_row('a'), _row('c')]),
        handler: (AddToCartIntent i) async => added.add(i),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    await tester.tap(find.byKey(const ValueKey<String>('wishlist-move-a')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));

    expect(added, hasLength(1));
    expect(added.single.productId, 'a');
    expect(added.single.lens, isNull);
    expect(find.byKey(const ValueKey<String>('wishlist-move-a')), findsNothing);
    expect(find.textContaining('is in your bag'), findsOneWidget);
  });

  testWidgets('a refused add stays on the list and says why', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    await tester.pumpWidget(
      _app(
        _Repo(<Map<String, dynamic>>[_row('a')]),
        handler: (AddToCartIntent _) async =>
            throw const ApiException(message: 'Only 1 left in stock'),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    await tester.tap(find.byKey(const ValueKey<String>('wishlist-move-a')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));

    expect(find.text('Only 1 left in stock'), findsOneWidget);
    expect(
      find.byKey(const ValueKey<String>('wishlist-move-a')),
      findsOneWidget,
    );
  });

  testWidgets('empty: an animated empty state with Browse frames', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    await tester.pumpWidget(_app(_Repo(<Map<String, dynamic>>[])));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.text('Nothing saved yet'), findsOneWidget);
    expect(find.text('Browse frames'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
