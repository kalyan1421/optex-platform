import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/features/commerce/domain/checkout_draft.dart';
import 'package:optex_mobile/features/commerce/domain/payments_config.dart';
import 'package:optex_mobile/features/commerce/state/payment_providers.dart';
import 'package:optex_mobile/features/commerce/ui/pesapal_webview_screen.dart';
import 'package:optex_mobile/features/commerce/ui/widgets/test_mode_banner.dart';
import 'package:optex_mobile/features/orders/domain/order.dart';
import 'package:optex_mobile/features/orders/ui/widgets/pending_payment_card.dart';

Widget _banner(PaymentsConfig config) => ProviderScope(
  overrides: [paymentsConfigProvider.overrideWith((Ref ref) async => config)],
  child: const MaterialApp(home: Scaffold(body: TestModeBanner())),
);

void main() {
  group('PaymentsConfig (C2/C8)', () {
    test('parses mode and methods', () {
      final PaymentsConfig c = PaymentsConfig.fromJson(<String, dynamic>{
        'mode': 'mock',
        'methods': <String>['cod', 'mpesa', 'pesapal'],
      });
      expect(c.isMock, isTrue);
      expect(c.isLive, isFalse);
      expect(c.codEnabled, isTrue);
    });

    test('garbage degrades to live + online rails', () {
      final PaymentsConfig c = PaymentsConfig.fromJson(<String, dynamic>{});
      expect(c.isLive, isTrue);
      expect(c.methods, <String>['mpesa', 'pesapal']);
    });

    test('checkout options follow the server order, COD first', () {
      expect(
        PaymentMethodOption.forWireMethods(<String>['cod', 'mpesa', 'pesapal']),
        <PaymentMethodOption>[
          PaymentMethodOption.cod,
          PaymentMethodOption.mpesa,
          PaymentMethodOption.pesapal,
        ],
      );
      expect(
        PaymentMethodOption.forWireMethods(<String>['bitcoin']),
        PaymentMethodOption.online,
      );
    });
  });

  group('TestModeBanner', () {
    testWidgets('shown in mock mode', (WidgetTester tester) async {
      await tester.pumpWidget(
        _banner(const PaymentsConfig(mode: 'mock', methods: <String>['mpesa'])),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('test-mode-banner')), findsOneWidget);
      expect(find.textContaining('no real money'), findsOneWidget);
    });

    testWidgets('shown in sandbox mode', (WidgetTester tester) async {
      await tester.pumpWidget(
        _banner(
          const PaymentsConfig(mode: 'sandbox', methods: <String>['mpesa']),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('test-mode-banner')), findsOneWidget);
    });

    testWidgets('hidden when live', (WidgetTester tester) async {
      await tester.pumpWidget(
        _banner(const PaymentsConfig(mode: 'live', methods: <String>['mpesa'])),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('test-mode-banner')), findsNothing);
    });
  });

  group('Pesapal return detection (C4/C9)', () {
    test('the storefront return route finishes, wherever it is hosted', () {
      expect(
        isPesapalReturnUrl(
          'https://optex-staging.vercel.app/payment/pesapal/return'
          '?OrderTrackingId=MOCK-1&OrderMerchantReference=OPX-1',
        ),
        isTrue,
      );
      expect(
        isPesapalReturnUrl('http://10.0.2.2:1112/payment/pesapal/return'),
        isTrue,
      );
    });

    test('Pesapal pages, 3-D Secure and the mock test screen do not', () {
      expect(
        isPesapalReturnUrl(
          'https://cybqa.pesapal.com/pesapaliframe/PesapalIframe3/Index'
          '?OrderTrackingId=abc',
        ),
        isFalse,
      );
      expect(isPesapalReturnUrl('https://acs.mybank.co.ke/3ds'), isFalse);
      expect(
        isPesapalReturnUrl(
          'https://optex-staging.vercel.app/payment/test'
          '?orderId=1&method=pesapal&ref=MOCK-1',
        ),
        isFalse,
      );
      expect(isPesapalReturnUrl('about:blank'), isFalse);
    });

    test('legacy callbacks and app schemes still finish', () {
      expect(
        isPesapalReturnUrl('https://shop.example/cb?OrderTrackingId=abc'),
        isTrue,
      );
      expect(isPesapalReturnUrl('optex://orders/1'), isTrue);
    });
  });

  group('error codes (C5/C7)', () {
    ApiException fromBody(int status, Map<String, dynamic> body) =>
        ApiException.fromDio(
          DioException(
            requestOptions: RequestOptions(path: '/x'),
            type: DioExceptionType.badResponse,
            response: Response<dynamic>(
              requestOptions: RequestOptions(path: '/x'),
              statusCode: status,
              data: body,
            ),
          ),
        );

    test('code is read from the envelope, falling back to error', () {
      expect(
        fromBody(409, <String, dynamic>{
          'code': 'ORDER_NOT_PAYABLE',
          'error': 'Conflict',
          'message': 'm',
        }).code,
        ApiException.orderNotPayable,
      );
      expect(fromBody(400, <String, dynamic>{'error': 'Bad'}).code, 'Bad');
    });

    test('known codes get customer copy', () {
      expect(
        paymentErrorCopy(
          const ApiException(
            message: 'x',
            statusCode: 409,
            code: ApiException.tooManyPendingOrders,
          ),
        ),
        contains('3 orders'),
      );
      expect(
        paymentErrorCopy(const ApiException(message: 'x', code: 'OTHER')),
        isNull,
      );
    });
  });

  group('pending orders (expiresAt)', () {
    OrderSummary order({
      String status = 'pending_payment',
      String method = 'mpesa',
      DateTime? expiresAt,
    }) => OrderSummary.fromJson(<String, dynamic>{
      'id': 'o1',
      'orderNumber': 'OPX-1',
      'status': status,
      'paymentStatus': 'pending',
      'paymentMethod': method,
      'totalKes': 1000,
      'discountKes': 0,
      'itemCount': 1,
      'expiresAt': expiresAt?.toUtc().toIso8601String(),
    });

    test('pay-now only for unexpired online pending orders', () {
      final DateTime now = DateTime(2026, 12, 7, 12);
      expect(
        order(expiresAt: now.add(const Duration(minutes: 30)))
            .canPayNow(now: now),
        isTrue,
      );
      expect(
        order(expiresAt: now.subtract(const Duration(minutes: 1)))
            .canPayNow(now: now),
        isFalse,
      );
      expect(order(method: 'cod').canPayNow(now: now), isFalse);
      expect(order(status: 'received').canPayNow(now: now), isFalse);
    });

    test('deadline label', () {
      final DateTime now = DateTime(2026, 12, 7, 12);
      expect(
        payByLabel(DateTime(2026, 12, 7, 13, 5), now: now),
        startsWith('Pay by 13:05'),
      );
      expect(
        payByLabel(DateTime(2026, 12, 8, 9, 0), now: now),
        startsWith('Pay by 8 Dec, 09:00'),
      );
    });
  });
}
