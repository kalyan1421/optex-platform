import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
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

  testWidgets('scrolling back up the form does not throw it away', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    await tester.pumpWidget(
      _app(_Repo(<Map<String, dynamic>>[_row('a1', isDefault: true)])),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('addresses-add')));
    await tester.pumpAndSettle();

    final Finder name = find.widgetWithText(TextFormField, 'Recipient name');
    await tester.enterText(name, 'Asha Test');
    await tester.fling(name, const Offset(0, 500), 2000);
    await tester.pumpAndSettle();
    await tester.dragFrom(
      tester.getCenter(find.text('Add an address')),
      const Offset(0, 500),
    );
    await tester.pumpAndSettle();
    // The strip of the page still showing above the sheet.
    await tester.tapAt(const Offset(180, 10));
    await tester.pumpAndSettle();
    expect(find.text('Asha Test'), findsOneWidget);

    await tester.tap(find.byTooltip('Cancel'));
    await tester.pumpAndSettle();
    expect(find.text('Asha Test'), findsNothing);
  });

  testWidgets('an address that is refused stays in the form with the reason', (
    WidgetTester tester,
  ) async {
    _phone(tester);
    final _Refusing repo = _Refusing(<Map<String, dynamic>>[
      _row('a1', isDefault: true, label: 'Home'),
    ]);
    await tester.pumpWidget(_app(repo));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Address options').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Edit address'));
    await tester.pumpAndSettle();

    // The default moves to another address; it is not switched off here.
    final Finder save = find.text('Save changes');
    await tester.scrollUntilVisible(
      save,
      200,
      scrollable: find
          .descendant(
            of: find.byType(BottomSheet),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    await tester.pumpAndSettle();
    expect(
      tester.widget<SwitchListTile>(find.byType(SwitchListTile)).onChanged,
      isNull,
    );

    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(find.text('That phone number is not valid.'), findsOneWidget);
    expect(save, findsOneWidget);

    repo.refuse = false;
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(save, findsNothing);
    expect(find.text('Address updated'), findsOneWidget);
  });
}

class _Refusing extends _Repo {
  _Refusing(super.rows);

  bool refuse = true;

  @override
  Future<Address> updateAddress(String id, AddressInput input) async {
    if (refuse) {
      throw const ApiException(
        statusCode: 400,
        message: 'That phone number is not valid.',
      );
    }
    return Address.fromJson(rows.first);
  }
}
