import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/features/account/data/account_repository.dart';
import 'package:optex_mobile/features/account/domain/address.dart';
import 'package:optex_mobile/features/account/state/account_providers.dart';
import 'package:optex_mobile/features/account/ui/addresses_screen.dart';

/// Saved addresses: default tag, the actions sheet, the forced replacement
/// when removing the default (P0-6), and the empty state.
class _Repo extends Fake implements AccountRepository {
  _Repo(this.rows);

  final List<Map<String, dynamic>> rows;
  final List<String> deleted = <String>[];

  @override
  Future<List<Address>> listAddresses() async =>
      rows.map(Address.fromJson).toList();

  @override
  Future<void> deleteAddress(String id) async {
    deleted.add(id);
    rows.removeWhere((Map<String, dynamic> r) => r['id'] == id);
  }

  @override
  Future<Address> setDefaultAddress(String id) async {
    for (final Map<String, dynamic> r in rows) {
      r['is_default'] = r['id'] == id;
    }
    return Address.fromJson(rows.firstWhere((r) => r['id'] == id));
  }
}

Map<String, dynamic> _row(String id, {bool isDefault = false, String? label}) =>
    <String, dynamic>{
      'id': id,
      'label': label,
      'name': 'Wanjiru Kamau',
      'phone': '+254 700 000 001',
      'address': 'Apartment 4B, Riverside Gardens, 14 Riverside Drive',
      'city': 'Nairobi',
      'county': 'Nairobi',
      'postal': '00100',
      'is_default': isDefault,
    };

Widget _app(_Repo repo) => ProviderScope(
  overrides: [accountRepositoryProvider.overrideWithValue(repo)],
  child: MaterialApp(theme: AppTheme.light, home: const AddressesScreen()),
);

void _phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(375 * 3, 812 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

void main() {
  testWidgets('cards with a default tag and no overflow at 375 wide', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    await tester.pumpWidget(
      _app(
        _Repo(<Map<String, dynamic>>[
          _row('b', label: 'Work'),
          _row('a', isDefault: true, label: 'Home'),
        ]),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.byKey(const Key('address-default-tag')), findsOneWidget);
    expect(find.byKey(const Key('addresses-add')), findsOneWidget);
    // Default first.
    expect(
      tester.getTopLeft(find.text('Home')).dy,
      lessThan(tester.getTopLeft(find.text('Work')).dy),
    );
    expect(tester.takeException(), isNull);
  });

  testWidgets('removing the default asks which address takes over', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    final _Repo repo = _Repo(<Map<String, dynamic>>[
      _row('a', isDefault: true, label: 'Home'),
      _row('b', label: 'Work'),
    ]);
    await tester.pumpWidget(_app(repo));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    await tester.tap(find.byKey(const ValueKey<String>('address-more-a')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('address-action-edit')), findsOneWidget);
    expect(find.byKey(const Key('address-action-default')), findsNothing);

    await tester.tap(find.byKey(const Key('address-action-remove')));
    await tester.pumpAndSettle();
    expect(find.text('Choose a new default'), findsOneWidget);

    // Nothing can be removed until a replacement is picked.
    final FilledButton confirm = tester.widget<FilledButton>(
      find.byKey(const Key('address-replace-confirm')),
    );
    expect(confirm.onPressed, isNull);
    expect(repo.deleted, isEmpty);
  });

  testWidgets('empty: the animated empty state offers to add one', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    await tester.pumpWidget(_app(_Repo(<Map<String, dynamic>>[])));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.text('No saved addresses'), findsOneWidget);
    expect(find.byKey(const Key('addresses-add-first')), findsOneWidget);
    expect(find.byKey(const Key('addresses-add')), findsNothing);
    expect(tester.takeException(), isNull);
  });
}
