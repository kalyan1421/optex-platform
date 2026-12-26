import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/features/commerce/domain/checkout_draft.dart';
import 'package:optex_mobile/features/commerce/domain/delivery_options.dart';
import 'package:optex_mobile/features/commerce/domain/payments_config.dart';

import 'support/checkout_harness.dart';

const ApiException _down = ApiException(
  message: ApiException.unreachable,
  isNetwork: true,
);

/// Checkout goes on without its delivery details or payment settings, but a
/// failed read must not pass for "none".
void main() {
  final SavedAddress home = savedAddress('home', '3 Ngong Rd');
  final Finder notice = find.byKey(const Key('delivery-load-notice'));

  testWidgets('addresses that did not load are not "no addresses"', (
    WidgetTester tester,
  ) async {
    bool up = false;
    await pumpCheckout(
      tester,
      addresses: () async => up ? <SavedAddress>[home] : throw _down,
    );
    expect(notice, findsOneWidget);
    expect(find.textContaining('saved addresses did not load'), findsOneWidget);

    up = true;
    await tester.tap(find.widgetWithText(TextButton, 'Try again'));
    await tester.pumpAndSettle();
    expect(notice, findsNothing);
    expect(find.textContaining('3 Ngong Rd'), findsWidgets);
  });

  testWidgets('a delivery fee that may be wrong says so', (
    WidgetTester tester,
  ) async {
    await pumpCheckout(
      tester,
      delivery: () => Future<DeliveryOptions>.error(_down),
    );
    expect(find.textContaining('delivery fee may differ'), findsOneWidget);
  });

  testWidgets('nothing is said when all is well', (WidgetTester tester) async {
    await pumpCheckout(tester);
    expect(notice, findsNothing);
  });

  testWidgets('cash stays chosen while the payment settings load, '
      'and when they cannot be read', (WidgetTester tester) async {
    final Completer<PaymentsConfig> answer = Completer<PaymentsConfig>();
    final FakeCheckoutRepo repo = FakeCheckoutRepo();
    await pumpCheckout(
      tester,
      checkout: repo,
      saved: <SavedAddress>[home],
      payments: () => answer.future,
    );
    answer.completeError(_down);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('checkout-place-order')));
    await tester.pumpAndSettle();
    expect(repo.placed.single['method'], PaymentMethodOption.cod);
  });
}
