import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/commerce/domain/branch_choice.dart';
import 'package:optex_mobile/features/commerce/domain/checkout_draft.dart';
import 'package:optex_mobile/features/commerce/domain/order.dart';

import 'support/checkout_harness.dart';

void main() {
  testWidgets('steps, payment cards and the sticky total fit 375×812', (
    WidgetTester tester,
  ) async {
    await pumpCheckout(
      tester,
      saved: <SavedAddress>[
        savedAddress('home', '3 Ngong Rd', isDefault: true),
      ],
    );

    expect(tester.takeException(), isNull);
    expect(find.text('How you’ll get it'), findsOneWidget);
    expect(selected(tester, 'delivery-mode-delivery'), isTrue);
    expect(find.byKey(const Key('delivery-mode-pickup')), findsOneWidget);
    // No stations configured: no station card.
    expect(find.byKey(const Key('delivery-mode-station')), findsNothing);
    // The server total, with free delivery folded in.
    expect(find.text('Place order · KSh 8,120'), findsOneWidget);

    await tester.drag(find.byType(ListView).first, const Offset(0, -3000));
    await tester.pumpAndSettle();
    expect(find.text('How you’ll pay'), findsOneWidget);
    expect(selected(tester, 'payment-method-cod'), isTrue);
    expect(find.byKey(const Key('payment-method-mpesa')), findsOneWidget);
    expect(find.byKey(const Key('payment-method-pesapal')), findsOneWidget);
    expect(find.byKey(const Key('checkout-summary')), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('cash on delivery to the default address places one order and '
      'opens the confirmation', (WidgetTester tester) async {
    final FakeCheckoutRepo repo = FakeCheckoutRepo();
    await pumpCheckout(
      tester,
      checkout: repo,
      saved: <SavedAddress>[
        savedAddress('work', '1 Moi Ave'),
        savedAddress('home', '3 Ngong Rd', isDefault: true),
      ],
    );
    await tester.tap(find.byKey(const Key('checkout-place-order')));
    await tester.pumpAndSettle();

    expect(repo.placed, hasLength(1));
    final ShippingAddress sent =
        repo.placed.single['address']! as ShippingAddress;
    expect(sent.address, '3 Ngong Rd');
    expect(repo.placed.single['method'], PaymentMethodOption.cod);
    expect(repo.placed.single['pickupBranchId'], isNull);
    expect(find.text('confirmation o1'), findsOneWidget);
  });

  testWidgets('placing the order works from the bottom of the page', (
    WidgetTester tester,
  ) async {
    final FakeCheckoutRepo repo = FakeCheckoutRepo();
    await pumpCheckout(
      tester,
      checkout: repo,
      saved: <SavedAddress>[
        savedAddress('home', '3 Ngong Rd', isDefault: true),
      ],
    );
    // A short phone, scrolled past the address to the summary.
    tester.view.physicalSize = const Size(375, 560);
    await tester.pumpAndSettle();
    await tester.drag(find.byType(ListView).first, const Offset(0, -4000));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('checkout-place-order')));
    await tester.pumpAndSettle();
    expect(repo.placed, hasLength(1));
  });

  testWidgets('an earlier order that was paid lets go of checkout', (
    WidgetTester tester,
  ) async {
    final FakeCheckoutRepo repo = FakeCheckoutRepo()
      ..current = Order.fromJson(
        orderJson(id: 'old', paymentStatus: 'paid', method: 'mpesa'),
      );
    await pumpCheckout(
      tester,
      checkout: repo,
      saved: <SavedAddress>[
        savedAddress('home', '3 Ngong Rd', isDefault: true),
      ],
      holding: Order.fromJson(
        orderJson(id: 'old', status: 'pending_payment', method: 'mpesa'),
      ),
    );
    expect(
      find.text('Order OPX-1001 is paid. This is a new order.'),
      findsOneWidget,
    );
    expect(find.text('How you’ll get it'), findsOneWidget);
    expect(find.byKey(const Key('checkout-place-order')), findsOneWidget);
  });

  testWidgets('collecting from a branch sends the branch id', (
    WidgetTester tester,
  ) async {
    final FakeCheckoutRepo repo = FakeCheckoutRepo();
    await pumpCheckout(
      tester,
      checkout: repo,
      saved: <SavedAddress>[
        savedAddress('home', '3 Ngong Rd', isDefault: true),
      ],
    );
    await tester.tap(find.byKey(const Key('delivery-mode-pickup')));
    await tester.pumpAndSettle();

    // Placing without a branch asks for one and sends nothing.
    await tester.tap(find.byKey(const Key('checkout-place-order')));
    await tester.pumpAndSettle();
    expect(repo.placed, isEmpty);
    expect(
      find.text('Choose the branch you want to collect from.'),
      findsOneWidget,
    );

    await tester.tap(find.byKey(const Key('choose-branch')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('branch-search')), findsOneWidget);
    expect(find.text('In alphabetical order'), findsOneWidget);
    await tester.tap(find.byKey(const Key('branch-row-b-westlands')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('chosen-branch')), findsOneWidget);
    expect(tester.takeException(), isNull);

    await tester.tap(find.byKey(const Key('checkout-place-order')));
    await tester.pumpAndSettle();
    expect(repo.placed.single['delivery'], DeliveryOption.pickup);
    expect(repo.placed.single['pickupBranchId'], 'b-westlands');
    final ShippingAddress sent =
        repo.placed.single['address']! as ShippingAddress;
    // Who collects: the account name and the saved phone, not typed again.
    expect(sent.name, 'Wanjiru Kamau');
    expect(sent.phone, '0712345678');
  });

  testWidgets('a new address is typed and validated before anything is sent', (
    WidgetTester tester,
  ) async {
    final FakeCheckoutRepo repo = FakeCheckoutRepo();
    await pumpCheckout(tester, checkout: repo);

    // No saved addresses: the form is open, name prefilled from the account.
    expect(find.byKey(const Key('address-street')), findsOneWidget);
    expect(find.text('Wanjiru Kamau'), findsOneWidget);

    await tester.tap(find.byKey(const Key('checkout-place-order')));
    await tester.pumpAndSettle();
    expect(repo.placed, isEmpty);
    expect(find.text('Please enter a phone number.'), findsOneWidget);

    await tester.enterText(
      find.byKey(const Key('address-phone')),
      '0700000001',
    );
    await tester.enterText(
      find.byKey(const Key('address-street')),
      '12 Kenyatta Ave',
    );
    await tester.enterText(find.byKey(const Key('address-city')), 'Nakuru');
    await tester.enterText(find.byKey(const Key('address-county')), 'Nakuru');
    await tester.tap(find.byKey(const Key('checkout-place-order')));
    await tester.pumpAndSettle();
    final ShippingAddress sent =
        repo.placed.single['address']! as ShippingAddress;
    expect(sent.address, '12 Kenyatta Ave');
    expect(sent.county, 'Nakuru');
  });

  test('branchOptions is what the picker lists', () {
    expect(
      branchOptions(const <PickupBranch>[westlandsBranch]).single.branch.name,
      'Westlands',
    );
  });
}
