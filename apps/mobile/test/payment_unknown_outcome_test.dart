// Starting an M-Pesa payment when the answer is lost.
//
// The page said "Nothing was charged" for every failed start. After a dropped
// connection that is a guess: the prompt can still reach the handset, and a
// customer who believed the page and paid again paid twice.
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/features/commerce/data/payments_repository.dart';
import 'package:optex_mobile/features/commerce/domain/checkout_draft.dart';
import 'package:optex_mobile/features/commerce/domain/order.dart';
import 'package:optex_mobile/features/commerce/domain/payment_attempt.dart';
import 'package:optex_mobile/features/commerce/state/checkout_providers.dart';
import 'package:optex_mobile/features/commerce/state/payment_providers.dart';
import 'package:optex_mobile/features/commerce/ui/widgets/payment_panel.dart';

import 'support/checkout_harness.dart';

class _Payments extends Fake implements PaymentsRepository {
  ApiException? error;

  @override
  Future<MpesaPush> startStkPush({
    required String orderId,
    required String phone,
  }) async => throw error!;

  @override
  Future<PesapalInitiation> startPesapal(String orderId) async => throw error!;
}

void main() {
  late _Payments payments;
  late FakeCheckoutRepo orders;
  late ProviderContainer container;

  setUp(() {
    payments = _Payments();
    orders = FakeCheckoutRepo();
    container = ProviderContainer(
      overrides: [
        authControllerProvider.overrideWith(SignedInAuth.new),
        paymentsRepositoryProvider.overrideWithValue(payments),
        checkoutRepositoryProvider.overrideWithValue(orders),
      ],
    );
  });
  tearDown(() => container.dispose());

  PaymentAttempt read() => container.read(paymentControllerProvider);
  Future<void> start(ApiException error) {
    payments.error = error;
    return container
        .read(paymentControllerProvider.notifier)
        .startMpesa(orderId: 'o1', phone: '0712345678');
  }

  for (final (String what, ApiException error) in <(String, ApiException)>[
    (
      'a dropped connection',
      const ApiException(message: ApiException.unreachable, isNetwork: true),
    ),
    (
      'a gateway error',
      const ApiException(message: ApiException.generic, statusCode: 502),
    ),
    (
      'M-Pesa not answering our server',
      const ApiException(
        message: 'M-Pesa did not answer in time.',
        statusCode: 503,
        code: 'PAYMENT_OUTCOME_UNKNOWN',
      ),
    ),
  ]) {
    test('$what is not called a failure', () async {
      await start(error);
      expect(read().phase, PaymentPhase.timedOut);
      expect(read().busy, isFalse);
    });
  }

  for (final (String what, ApiException error) in <(String, ApiException)>[
    ('a refusal', const ApiException(message: 'Bad number', statusCode: 400)),
    (
      'M-Pesa turning it down',
      const ApiException(
        message: 'M-Pesa is not available right now.',
        statusCode: 503,
        code: 'PAYMENT_NOT_STARTED',
      ),
    ),
  ]) {
    test('$what is a failure', () async {
      await start(error);
      expect(read().phase, PaymentPhase.failed);
      expect(read().message, error.message);
    });
  }

  test('"Check again" finds the payment on the order', () async {
    await start(
      const ApiException(message: ApiException.unreachable, isNetwork: true),
    );
    orders.current = Order.fromJson(
      orderJson(status: 'pending_payment', method: 'mpesa'),
    );
    await container.read(paymentControllerProvider.notifier).recheck();
    expect(read().phase, PaymentPhase.timedOut);

    orders.current = Order.fromJson(
      orderJson(paymentStatus: 'paid', method: 'mpesa'),
    );
    await container.read(paymentControllerProvider.notifier).recheck();
    expect(read().phase, PaymentPhase.success);
  });

  Future<void> pumpPanel(
    WidgetTester tester,
    PaymentPhase phase,
    PaymentMethodOption method,
  ) => tester.pumpWidget(
    MaterialApp(
      home: Scaffold(
        body: SingleChildScrollView(
          child: PaymentPanel(
            order: Order.fromJson(orderJson(status: 'pending_payment')),
            attempt: PaymentAttempt(phase: phase, method: method),
            method: method,
            defaultPhone: '0712345678',
            onMethodChanged: (_) {},
            onStartMpesa: (_) {},
            onStartPesapal: () {},
            onRecheck: () {},
          ),
        ),
      ),
    ),
  );

  testWidgets('a payment nobody can vouch for can always be checked', (
    WidgetTester tester,
  ) async {
    await pumpPanel(tester, PaymentPhase.timedOut, PaymentMethodOption.mpesa);
    expect(find.text('Check again'), findsOneWidget);
    expect(find.textContaining('Nothing was charged'), findsNothing);
  });

  testWidgets('only a failed M-Pesa payment says nothing was charged', (
    WidgetTester tester,
  ) async {
    await pumpPanel(tester, PaymentPhase.failed, PaymentMethodOption.mpesa);
    expect(find.textContaining('Nothing was charged'), findsOneWidget);
    await pumpPanel(tester, PaymentPhase.failed, PaymentMethodOption.pesapal);
    expect(find.textContaining('Nothing was charged'), findsNothing);
    expect(find.textContaining('No money has left'), findsNothing);
  });
}
