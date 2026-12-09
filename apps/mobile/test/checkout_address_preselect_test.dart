import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/commerce/domain/checkout_draft.dart';
import 'package:optex_mobile/features/commerce/domain/order.dart';
import 'package:optex_mobile/features/commerce/ui/checkout_screen.dart';

import 'support/checkout_harness.dart';

SavedAddress _addr(String id, String street, {bool isDefault = false}) =>
    SavedAddress(
      id: id,
      isDefault: isDefault,
      label: id,
      shipping: ShippingAddress(
        name: 'Wanjiru $id',
        phone: '0712345678',
        address: street,
        city: 'Nairobi',
        county: 'Nairobi',
      ),
    );

void main() {
  group('preferredSavedAddress', () {
    final SavedAddress newest = _addr('newest', '1 Moi Ave');
    final SavedAddress used = _addr('used', '2 Kenyatta Ave');
    final SavedAddress home = _addr('home', '3 Ngong Rd', isDefault: true);

    test('is null with no saved addresses', () {
      expect(preferredSavedAddress(const <SavedAddress>[]), isNull);
    });

    test('prefers the default, wherever it sits', () {
      expect(
        preferredSavedAddress(<SavedAddress>[
          newest,
          used,
          home,
        ], lastUsedId: 'used')?.id,
        'home',
      );
    });

    test('falls back to the last-used address when there is no default', () {
      expect(
        preferredSavedAddress(<SavedAddress>[
          newest,
          used,
        ], lastUsedId: 'used')?.id,
        'used',
      );
    });

    test('ignores a last-used id that no longer exists', () {
      expect(
        preferredSavedAddress(<SavedAddress>[
          newest,
          used,
        ], lastUsedId: 'deleted')?.id,
        'newest',
      );
    });
  });

  // The redesigned checkout shows saved addresses as cards. The intent is the
  // same as when they were chips: the default is chosen for the customer,
  // else the one they used last, and with none saved the form is open.
  group('checkout preselects a saved address', () {
    testWidgets('chooses the default saved address, wherever it sits', (
      WidgetTester tester,
    ) async {
      await pumpCheckout(
        tester,
        saved: <SavedAddress>[
          _addr('work', '1 Moi Ave'),
          _addr('home', '3 Ngong Rd', isDefault: true),
        ],
      );
      expect(selected(tester, 'saved-address-home'), isTrue);
      expect(selected(tester, 'saved-address-work'), isFalse);
      // Nothing to type: the card is the address.
      expect(find.byKey(const Key('address-street')), findsNothing);
    });

    testWidgets('uses the last-used address when none is default', (
      WidgetTester tester,
    ) async {
      await pumpCheckout(
        tester,
        saved: <SavedAddress>[
          _addr('work', '1 Moi Ave'),
          _addr('home', '3 Ngong Rd'),
        ],
        lastUsed: 'home',
      );
      expect(selected(tester, 'saved-address-home'), isTrue);
      expect(selected(tester, 'saved-address-work'), isFalse);
    });

    testWidgets('opens an empty form with no saved addresses', (
      WidgetTester tester,
    ) async {
      await pumpCheckout(tester);
      expect(find.byKey(const Key('saved-address-home')), findsNothing);
      expect(find.byKey(const Key('checkout-new-address')), findsNothing);
      expect(find.byKey(const Key('address-street')), findsOneWidget);
      final TextFormField street = tester.widget<TextFormField>(
        find.byKey(const Key('address-street')),
      );
      expect(street.controller!.text, isEmpty);
    });

    testWidgets('"Add a new address" swaps the card for the form', (
      WidgetTester tester,
    ) async {
      await pumpCheckout(
        tester,
        saved: <SavedAddress>[_addr('home', '3 Ngong Rd', isDefault: true)],
      );
      await tester.tap(find.byKey(const Key('checkout-new-address')));
      await tester.pumpAndSettle();
      expect(selected(tester, 'saved-address-home'), isFalse);
      expect(find.byKey(const Key('address-street')), findsOneWidget);
    });
  });

  group('mock Pesapal dialog', () {
    test('shows the order number and the server total', () {
      final Order order = Order.fromJson(<String, dynamic>{
        'id': 'o1',
        'orderNumber': 'OPX-1001',
        'status': 'pending_payment',
        'paymentStatus': 'pending',
        'totalKes': 6380,
        'items': <dynamic>[],
      });
      final String text = mockPesapalSummary(order);
      expect(text, contains('OPX-1001'));
      expect(text, contains('6,380'));
    });
  });
}
