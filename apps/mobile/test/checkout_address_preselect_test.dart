import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/commerce/domain/checkout_draft.dart';
import 'package:optex_mobile/features/commerce/domain/order.dart';
import 'package:optex_mobile/features/commerce/state/checkout_providers.dart';
import 'package:optex_mobile/features/commerce/ui/checkout_screen.dart';
import 'package:optex_mobile/features/commerce/ui/widgets/shipping_address_form.dart';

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

  group('ShippingAddressForm preselect', () {
    Future<GlobalKey<ShippingAddressFormState>> pump(
      WidgetTester tester, {
      required List<SavedAddress> saved,
      String? lastUsed,
    }) async {
      final GlobalKey<ShippingAddressFormState> key =
          GlobalKey<ShippingAddressFormState>();
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            savedAddressesProvider.overrideWith((Ref ref) async => saved),
            lastUsedAddressIdProvider.overrideWith((Ref ref) async => lastUsed),
          ],
          child: MaterialApp(
            home: Scaffold(
              body: SingleChildScrollView(
                child: ShippingAddressForm(
                  key: key,
                  delivery: DeliveryOption.values.firstWhere(
                    (DeliveryOption d) => d != DeliveryOption.pickup,
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      return key;
    }

    testWidgets('fills the form from the default saved address', (
      WidgetTester tester,
    ) async {
      final GlobalKey<ShippingAddressFormState> key = await pump(
        tester,
        saved: <SavedAddress>[
          _addr('work', '1 Moi Ave'),
          _addr('home', '3 Ngong Rd', isDefault: true),
        ],
      );
      expect(find.text('3 Ngong Rd'), findsOneWidget);
      expect(key.currentState!.selectedAddressId, 'home');
      final ChoiceChip chip = tester.widget<ChoiceChip>(
        find.widgetWithText(ChoiceChip, 'home'),
      );
      expect(chip.selected, isTrue);
    });

    testWidgets('uses the last-used address when none is default', (
      WidgetTester tester,
    ) async {
      final GlobalKey<ShippingAddressFormState> key = await pump(
        tester,
        saved: <SavedAddress>[
          _addr('work', '1 Moi Ave'),
          _addr('home', '3 Ngong Rd'),
        ],
        lastUsed: 'home',
      );
      expect(find.text('3 Ngong Rd'), findsOneWidget);
      expect(key.currentState!.selectedAddressId, 'home');
    });

    testWidgets('leaves the form empty with no saved addresses', (
      WidgetTester tester,
    ) async {
      final GlobalKey<ShippingAddressFormState> key = await pump(
        tester,
        saved: const <SavedAddress>[],
      );
      expect(key.currentState!.selectedAddressId, isNull);
      expect(find.byType(ChoiceChip), findsNothing);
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
