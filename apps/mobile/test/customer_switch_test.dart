import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show ProviderBase;
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:optex_mobile/core/auth/auth_models.dart';
import 'package:optex_mobile/core/models/paginated.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/core/router/app_router.dart';
import 'package:optex_mobile/core/router/routes.dart';
import 'package:optex_mobile/core/theme/app_theme.dart';
import 'package:optex_mobile/core/widgets/app_messenger.dart';
import 'package:optex_mobile/features/clinical/data/eye_records_repository.dart';
import 'package:optex_mobile/features/clinical/data/issued_prescriptions_repository.dart';
import 'package:optex_mobile/features/clinical/data/prescriptions_repository.dart';
import 'package:optex_mobile/features/clinical/domain/eye_record.dart';
import 'package:optex_mobile/features/clinical/domain/issued_prescription.dart';
import 'package:optex_mobile/features/clinical/domain/prescription.dart';
import 'package:optex_mobile/features/clinical/state/appointments_providers.dart';
import 'package:optex_mobile/features/clinical/state/clinical_providers.dart';
import 'package:optex_mobile/features/clinical/state/eye_care_providers.dart';
import 'package:optex_mobile/features/clinical/state/issued_prescriptions_providers.dart';
import 'package:optex_mobile/features/clinical/state/prescriptions_providers.dart';
import 'package:optex_mobile/features/clinical/ui/prescriptions_screen.dart';
import 'package:optex_mobile/features/orders/data/orders_repository.dart';
import 'package:optex_mobile/features/orders/domain/cancellation.dart';
import 'package:optex_mobile/features/orders/domain/order.dart';
import 'package:optex_mobile/features/orders/state/orders_providers.dart';
import 'package:optex_mobile/features/orders/ui/orders_screen.dart';

import 'support/catalog_fakes.dart';

/// Two customers on one phone. Ann uses the app and signs out, then Ben signs
/// in. Nothing of Ann's may be on screen, whether Ben's own data is still on
/// its way or cannot be loaded at all.
///
/// Riverpod keeps a provider's last value through a reload *and* on the error
/// that follows one, so a screen reading `.value` showed it in both cases.
class _Auth extends AuthController {
  @override
  AuthState build() => _of('ann');

  static AuthState _of(String id) => AuthState(
    status: AuthStatus.authenticated,
    user: AuthUser(id: id, email: '$id@example.test', fullName: id),
  );

  void signIn(String id) => state = _of(id);
  void signOut() => state = AuthState.signedOut;
  void expire() => state = AuthState.sessionEnded;
}

/// What the server does for the customer who is asking.
enum _Server { answers, slow, down }

class _Backend {
  String customer = 'ann';
  _Server mode = _Server.answers;

  Future<T> reply<T>(T Function(String customer) body) => switch (mode) {
    _Server.answers => Future<T>.value(body(customer)),
    _Server.slow => Completer<T>().future,
    _Server.down => Future<T>.error(
      const ApiException(message: 'No connection', isNetwork: true),
    ),
  };
}

class _Orders extends Fake implements OrdersRepository {
  _Orders(this.backend);
  final _Backend backend;

  Map<String, dynamic> _json(String who) => <String, dynamic>{
    'id': 'o-$who',
    'orderNumber': 'OPX-$who',
    'status': 'received',
    'paymentStatus': 'pending',
    'totalKes': 3500,
    'itemCount': 1,
    'createdAt': '2026-12-25T00:00:00Z',
    'lines': <dynamic>[],
    'items': <dynamic>[],
  };

  @override
  Future<Paginated<OrderSummary>> list({int page = 1, int pageSize = 20}) =>
      backend.reply(
        (String who) => Paginated<OrderSummary>(
          items: <OrderSummary>[OrderSummary.fromJson(_json(who))],
          total: 1,
          page: 1,
          pageSize: 20,
        ),
      );

  @override
  Future<OrderDetail> detail(String id) =>
      backend.reply((String who) => OrderDetail.fromJson(_json(who)));

  @override
  Future<CancellationStatus> cancellationStatus(String id) =>
      Completer<CancellationStatus>().future;
}

class _Uploads extends Fake implements PrescriptionsRepository {
  _Uploads(this.backend);
  final _Backend backend;

  @override
  Future<List<Prescription>> list() => backend.reply(
    (String who) => <Prescription>[
      Prescription.fromJson(<String, dynamic>{
        'id': 'p-$who',
        'status': 'pending',
        'created_at': '2026-11-20T09:00:00Z',
        'file_url': '$who/p.jpg',
      }),
    ],
  );
}

class _Issued extends Fake implements IssuedPrescriptionsRepository {
  _Issued(this.backend);
  final _Backend backend;

  @override
  Future<List<IssuedPrescription>> list() => backend.reply(
    (String who) => <IssuedPrescription>[
      IssuedPrescription.fromJson(<String, dynamic>{
        'id': 'rx-$who',
        'prescription_number': 'RX-$who',
        'issued_by_name': 'Dr Wanjiru',
        'signed_at': '2026-12-07T07:00:00Z',
        'valid_until': '2028-12-07',
        'sphere_od': '-1.25',
      })!,
    ],
  );
}

class _Records extends Fake implements EyeRecordsRepository {
  _Records(this.backend);
  final _Backend backend;

  @override
  Future<List<EyeRecord>> list() => backend.reply(
    (String who) => <EyeRecord>[
      EyeRecord.fromJson(<String, dynamic>{
        'id': 'e-$who',
        'full_name': 'Name $who',
        'status': 'submitted',
        'created_at': '2026-10-02T09:00:00Z',
        'sphere_od': -0.75,
      }),
    ],
  );
}

void main() {
  late _Backend backend;
  late ProviderContainer container;

  _Auth auth() => container.read(authControllerProvider.notifier) as _Auth;

  void start() {
    backend = _Backend();
    container = ProviderContainer(
      retry: (_, _) => null,
      overrides: <dynamic>[
        ...catalogOverrides(FakeCatalogRepository(), realAuth: true),
        authControllerProvider.overrideWith(_Auth.new),
        ordersRepositoryProvider.overrideWithValue(_Orders(backend)),
        prescriptionsRepositoryProvider.overrideWithValue(_Uploads(backend)),
        issuedPrescriptionsRepositoryProvider.overrideWithValue(
          _Issued(backend),
        ),
        eyeRecordsRepositoryProvider.overrideWithValue(_Records(backend)),
      ].cast(),
    );
    addTearDown(container.dispose);
  }

  Future<void> show(WidgetTester tester, Widget home) => tester.pumpWidget(
    UncontrolledProviderScope(
      container: container,
      child: MaterialApp(theme: AppTheme.light, home: home),
    ),
  );

  Future<void> frames(WidgetTester tester) async {
    for (int i = 0; i < 6; i++) {
      await tester.pump(const Duration(milliseconds: 200));
    }
  }

  const String signInFirst = 'Please sign in to see this.';

  for (final _Server mode in <_Server>[_Server.slow, _Server.down]) {
    group('Ben signs in and the server is ${mode.name}:', () {
      testWidgets('no order of Ann\'s', (WidgetTester tester) async {
        usePhoneSize(tester);
        start();
        await show(tester, const OrdersScreen());
        await frames(tester);
        expect(find.textContaining('OPX-ann'), findsOneWidget);

        // Her tab stays alive the whole time, as it does in the app.
        auth().signOut();
        await frames(tester);
        expect(find.textContaining('OPX-ann'), findsNothing);
        expect(find.text(signInFirst), findsOneWidget);
        backend
          ..customer = 'ben'
          ..mode = mode;
        auth().signIn('ben');
        await tester.pump();
        expect(find.textContaining('OPX-ann'), findsNothing);
        // Nor may it go on telling him to sign in.
        expect(find.text(signInFirst), findsNothing);
        await frames(tester);
        expect(find.textContaining('OPX-ann'), findsNothing);
        expect(find.text(signInFirst), findsNothing);

        backend.mode = _Server.answers;
        container.invalidate(ordersFeedProvider);
        await frames(tester);
        expect(find.textContaining('OPX-ben'), findsOneWidget);
      });

      testWidgets('no prescription of Ann\'s', (WidgetTester tester) async {
        usePhoneSize(tester);
        start();
        await show(tester, const PrescriptionsScreen());
        await frames(tester);
        expect(find.textContaining('RX-ann'), findsWidgets);

        // The page is closed when she signs out, and opened again by Ben.
        await show(tester, const SizedBox());
        auth().signOut();
        await frames(tester);
        backend
          ..customer = 'ben'
          ..mode = mode;
        auth().signIn('ben');
        await show(tester, const PrescriptionsScreen());
        for (final AsyncValue<Object> list in <AsyncValue<Object>>[
          container.read(prescriptionsProvider),
          container.read(issuedPrescriptionsProvider),
          container.read(eyeRecordsProvider),
        ]) {
          expect(list.ownValue, isNull);
        }
        expect(find.byType(Card), findsNothing);
        expect(find.textContaining('RX-ann'), findsNothing);
        await frames(tester);
        expect(find.byType(Card), findsNothing);
        expect(find.textContaining('-0.75'), findsNothing);
        for (final AsyncValue<Object> list in <AsyncValue<Object>>[
          container.read(prescriptionsProvider),
          container.read(issuedPrescriptionsProvider),
          container.read(eyeRecordsProvider),
        ]) {
          expect(list.ownValue, isNull);
        }
      });

      testWidgets('an order Ann left open in the Orders tab is closed', (
        WidgetTester tester,
      ) async {
        usePhoneSize(tester);
        start();
        final GoRouter router = container.read(routerProvider);
        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: container,
            child: MaterialApp.router(
              theme: AppTheme.light,
              scaffoldMessengerKey: appMessengerKey,
              routerConfig: router,
            ),
          ),
        );
        await frames(tester);
        await tester.tap(find.text('Orders'));
        await frames(tester);
        router.go(Routes.orderDetailOf('o-ann'));
        await frames(tester);
        expect(find.textContaining('OPX-ann'), findsWidgets);

        // Coming back to the tab finds the order still open, for Ann.
        await tester.tap(find.text('Home'));
        await frames(tester);
        await tester.tap(find.text('Orders'));
        await frames(tester);
        expect(router.state.uri.path, Routes.orderDetailOf('o-ann'));

        await tester.tap(find.text('Home'));
        await frames(tester);
        auth().signOut();
        await frames(tester);
        backend
          ..customer = 'ben'
          ..mode = mode;
        auth().signIn('ben');
        await frames(tester);
        await tester.tap(find.text('Orders'));
        await tester.pump();
        expect(find.textContaining('OPX-ann'), findsNothing);
        await frames(tester);
        expect(find.textContaining('OPX-ann'), findsNothing);
        expect(router.state.uri.path, Routes.orders);
        await tester.pump(const Duration(seconds: 5));
        await frames(tester);
      });
    });
  }

  test(
    'a refresh already waiting does not pass Ann\'s data off as Ben\'s',
    () async {
      start();
      final List<ProviderBase<AsyncValue<Object>>> lists =
          <ProviderBase<AsyncValue<Object>>>[
            ordersFeedProvider,
            prescriptionsProvider,
            eyeRecordsProvider,
          ];
      for (final ProviderBase<AsyncValue<Object>> list in lists) {
        container.read(list);
      }
      await pumpEventQueue();
      for (final ProviderBase<AsyncValue<Object>> list in lists) {
        expect(container.read(list).ownValue, isNotNull, reason: '$list');
        container.invalidate(list);
      }

      auth().signOut();
      await pumpEventQueue();
      backend
        ..customer = 'ben'
        ..mode = _Server.slow;
      auth().signIn('ben');
      await pumpEventQueue();
      for (final ProviderBase<AsyncValue<Object>> list in lists) {
        expect(container.read(list).ownValue, isNull, reason: '$list');
      }
    },
  );

  group('a form left half filled', () {
    void annFillsIn() {
      container
          .read(bookingControllerProvider.notifier)
          .prefill(name: 'Ann', phone: '0711');
      container.read(intakeControllerProvider.notifier)
        ..prefill(name: 'Ann', phone: '0711', email: 'ann@example.test')
        ..toggleCondition('Glaucoma');
    }

    String booking() => container.read(bookingControllerProvider).contactName;
    List<String> health() =>
        container.read(intakeControllerProvider).draft.conditions;

    test('is gone once she signs out, and for the next customer', () {
      start();
      annFillsIn();
      expect(booking(), 'Ann');
      auth().signOut();
      expect(booking(), isEmpty);
      expect(health(), isEmpty);
    });

    test('is gone when somebody else signs in after her session ended', () {
      start();
      annFillsIn();
      auth().expire();
      auth().signIn('ben');
      expect(booking(), isEmpty);
      expect(health(), isEmpty);
      expect(container.read(contactProfileProvider).ownValue, isNull);
    });

    test('is kept when she only had to sign in again', () {
      start();
      annFillsIn();
      auth().expire();
      expect(booking(), 'Ann');
      auth().signIn('ann');
      expect(booking(), 'Ann');
      expect(health(), <String>['Glaucoma']);
    });

    test('is kept when a guest signs in to finish it', () {
      start();
      auth().signOut();
      annFillsIn();
      auth().signIn('ann');
      expect(booking(), 'Ann');
      expect(health(), <String>['Glaucoma']);
    });
  });
}
