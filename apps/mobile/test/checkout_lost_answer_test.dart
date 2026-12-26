// "Place order" when the server's answer never arrives.
//
// The order may exist all the same. Sending again made a second one, and the
// page said "No internet connection" over an order that had gone through.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/features/commerce/domain/checkout_draft.dart';
import 'package:optex_mobile/features/commerce/domain/cart.dart';
import 'package:optex_mobile/features/commerce/domain/order.dart';

import 'support/checkout_harness.dart';

const ApiException _dropped = ApiException(
  message: ApiException.unreachable,
  isNetwork: true,
);

Order _order({DateTime? at, String id = 'o9'}) =>
    Order.fromJson(orderJson(id: id, createdAt: at ?? DateTime.now()));

void main() {
  final List<SavedAddress> home = <SavedAddress>[
    savedAddress('home', '3 Ngong Rd', isDefault: true),
  ];
  final Finder place = find.byKey(const Key('checkout-place-order'));

  Future<void> tapPlace(WidgetTester tester) async {
    await tester.tap(place);
    await tester.pumpAndSettle();
  }

  testWidgets('an order that went through is found and opened', (
    WidgetTester tester,
  ) async {
    final FakeCheckoutCartRepo bag = FakeCheckoutCartRepo();
    final FakeCheckoutRepo repo = FakeCheckoutRepo();
    repo.onPlace.add(() {
      bag.cart = Cart.empty;
      repo.newest = _order();
      throw _dropped;
    });
    await pumpCheckout(tester, saved: home, checkout: repo, bag: bag);
    await tapPlace(tester);

    expect(find.text('confirmation o9'), findsOneWidget);
    expect(repo.placed, hasLength(1));
  });

  testWidgets('an order that did not go through can be sent again', (
    WidgetTester tester,
  ) async {
    final FakeCheckoutRepo repo = FakeCheckoutRepo();
    repo.onPlace.add(() => throw _dropped);
    await pumpCheckout(tester, saved: home, checkout: repo);
    await tapPlace(tester);
    expect(find.text(ApiException.unreachable), findsOneWidget);
    expect(find.byKey(const Key('checkout-my-orders')), findsNothing);

    await tapPlace(tester);
    expect(find.text('confirmation o1'), findsOneWidget);
    expect(repo.placed, hasLength(2));
  });

  testWidgets('a slow first attempt that finishes later is not repeated', (
    WidgetTester tester,
  ) async {
    final FakeCheckoutCartRepo bag = FakeCheckoutCartRepo();
    final FakeCheckoutRepo repo = FakeCheckoutRepo();
    repo.onPlace.add(() => throw _dropped);
    await pumpCheckout(tester, saved: home, checkout: repo, bag: bag);
    await tapPlace(tester);
    // It was still being worked on when we looked.
    bag.cart = Cart.empty;
    repo.newest = _order();

    await tapPlace(tester);
    expect(find.text('confirmation o9'), findsOneWidget);
    expect(repo.placed, hasLength(1));
  });

  testWidgets('when it cannot be looked up, the page says it may exist and '
      'sends nothing more', (WidgetTester tester) async {
    final FakeCheckoutCartRepo bag = FakeCheckoutCartRepo();
    final FakeCheckoutRepo repo = FakeCheckoutRepo();
    repo.onPlace.add(() {
      bag.error = _dropped;
      throw _dropped;
    });
    await pumpCheckout(tester, saved: home, checkout: repo, bag: bag);
    await tapPlace(tester);
    expect(find.textContaining('may have been placed'), findsOneWidget);

    await tapPlace(tester);
    expect(repo.placed, hasLength(1));
    await tester.tap(find.byKey(const Key('checkout-my-orders')));
    await tester.pumpAndSettle();
    expect(find.text('my orders'), findsOneWidget);
  });

  testWidgets('an old order is not taken for the lost one', (
    WidgetTester tester,
  ) async {
    final FakeCheckoutCartRepo bag = FakeCheckoutCartRepo();
    final FakeCheckoutRepo repo = FakeCheckoutRepo();
    repo.onPlace.add(() {
      bag.cart = Cart.empty;
      repo.newest = _order(
        at: DateTime.now().subtract(const Duration(days: 2)),
      );
      throw _dropped;
    });
    await pumpCheckout(tester, saved: home, checkout: repo, bag: bag);
    await tapPlace(tester);
    expect(find.textContaining('confirmation'), findsNothing);
    expect(find.textContaining('may have been placed'), findsOneWidget);
  });

  testWidgets('a refusal is brought into view from the bottom of the page', (
    WidgetTester tester,
  ) async {
    final FakeCheckoutRepo repo = FakeCheckoutRepo();
    repo.onPlace.add(
      () => throw const ApiException(
        message: 'Only 1 of "Nairobi Round" left. You asked for 2.',
        statusCode: 409,
      ),
    );
    await pumpCheckout(tester, saved: home, checkout: repo);
    await tester.drag(find.byType(ListView).first, const Offset(0, -3000));
    await tester.pumpAndSettle();
    await tapPlace(tester);

    final Finder reason = find.textContaining('Only 1 of "Nairobi Round"');
    expect(tester.getTopLeft(reason).dy, inInclusiveRange(0, 700));
    expect(repo.placed, hasLength(1));
  });
}
