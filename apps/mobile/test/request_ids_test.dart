import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/auth/auth_models.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/core/widgets/app_messenger.dart';
import 'package:optex_mobile/features/catalog/data/lens_power_repository.dart';
import 'package:optex_mobile/features/catalog/data/manual_power.dart';
import 'package:optex_mobile/features/clinical/data/prescriptions_repository.dart';
import 'package:optex_mobile/features/clinical/domain/scan_file.dart';
import 'package:optex_mobile/features/commerce/state/cart_providers.dart';
import 'package:optex_mobile/features/orders/ui/widgets/buy_again_button.dart';
import 'package:optex_mobile/features/support/request_ids.dart';

import 'support/repeat_server.dart';

/// What happens when the server did the work and its answer was lost, and the
/// customer (or the app) sends the same thing again.

class _Auth extends AuthController {
  @override
  AuthState build() => const AuthState(
    status: AuthStatus.authenticated,
    user: AuthUser(id: 'u1'),
  );

  void become(String id) => state = AuthState(
    status: AuthStatus.authenticated,
    user: AuthUser(id: id),
  );
}

void main() {
  group('RequestIds', () {
    test('ids are long, plain and never the same', () {
      final Set<String> made = <String>{
        for (int i = 0; i < 200; i++) newRequestId(),
      };
      expect(made, hasLength(200));
      // What the API accepts, see `REQUEST_ID_PATTERN`.
      expect(made, everyElement(matches(r'^[A-Za-z0-9][A-Za-z0-9._-]{7,63}$')));
    });

    test('an id lasts until an answer says that it worked', () async {
      final RequestIds ids = RequestIds();
      final List<String> sent = <String>[];
      Future<void> press(String what, {bool lost = false}) => ids
          .send<void>(what, (String id) async {
            sent.add(id);
            if (lost) throw StateError('lost');
          })
          .catchError((Object _) {});

      await press('a', lost: true);
      await press('b');
      await press('a');
      await press('a');
      expect(sent[2], sent[0], reason: 'the same action, tried again');
      expect(sent[1], isNot(sent[0]), reason: 'another action');
      expect(sent[3], isNot(sent[0]), reason: 'confirmed, so this is more');
    });
  });

  group('the bag', () {
    late RepeatServer server;
    late ProviderContainer c;

    setUp(() {
      server = RepeatServer();
      c = ProviderContainer(
        overrides: [
          authControllerProvider.overrideWith(_Auth.new),
          apiClientProvider.overrideWithValue(server.client()),
        ],
      );
      addTearDown(c.dispose);
    });

    Future<CartActionResult> add([int quantity = 1]) => c
        .read(cartControllerProvider.notifier)
        .addItem(productId: 'p1', quantity: quantity);

    test('an add pressed again after a lost answer counts once', () async {
      await c.read(cartControllerProvider.future);
      server.lose(1);
      final CartActionResult first = await add();
      expect(first.succeeded, isFalse);
      expect(first.message, contains('Trying again will not add it twice.'));
      // It had gone in, and the bag says so without being asked.
      await pumpEventQueue();
      expect(c.read(cartItemCountProvider), 1);

      expect((await add()).succeeded, isTrue);
      expect(server.ids[0], isNotNull);
      expect(server.ids[1], server.ids[0]);
      expect(server.bag, <String, int>{'p1': 1});

      await add();
      expect(server.bag, <String, int>{
        'p1': 2,
      }, reason: 'one more, on purpose');
    });

    test('another quantity is another add', () async {
      await c.read(cartControllerProvider.future);
      server.lose(1);
      await add();
      await add(2);
      expect(server.ids[1], isNot(server.ids[0]));
      expect(server.bag, <String, int>{'p1': 3});
    });

    test('after a change to the bag, the same add means one more', () async {
      await c.read(cartControllerProvider.future);
      server.lose(1);
      await add();
      await c.read(cartControllerProvider.notifier).setQuantity('p1', 2);
      await add();
      expect(server.bag, <String, int>{'p1': 3});
    });

    test('it is added again when the first has left the bag since', () async {
      await c.read(cartControllerProvider.future);
      server.lose(1);
      await add();
      server.bag.clear(); // ordered on another phone
      expect((await add()).succeeded, isTrue);
      expect(server.bag, <String, int>{'p1': 1});
      expect(c.read(cartItemCountProvider), 1);
    });

    test('the same frame with other lenses does not pass for it', () async {
      await c.read(cartControllerProvider.future);
      server.lose(1);
      await add();
      server.bag.clear();
      server.otherLenses['p1'] = 1;
      expect((await add()).succeeded, isTrue);
      expect(server.bag, <String, int>{'p1': 1});
      expect(c.read(cartItemCountProvider), 2);
    });

    test('a server that does not say so is asked for the frame', () async {
      server.saysRepeat = false;
      await c.read(cartControllerProvider.future);
      server.lose(1);
      await add();
      await add();
      expect(server.bag, <String, int>{'p1': 1}, reason: 'still there');

      server.lose(1);
      await add();
      server.bag.clear();
      await add();
      expect(server.bag, <String, int>{'p1': 1}, reason: 'gone, so added');
    });

    test('the next customer on this phone starts with no old ids', () async {
      final RequestIds before = c.read(cartRequestIdsProvider);
      (c.read(authControllerProvider.notifier) as _Auth).become('u2');
      expect(c.read(cartRequestIdsProvider), isNot(same(before)));
    });

    Future<void> openOrder(WidgetTester tester) => tester.pumpWidget(
      UncontrolledProviderScope(
        container: c,
        child: MaterialApp(
          scaffoldMessengerKey: appMessengerKey,
          home: const Scaffold(body: BuyAgainButton(orderId: 'o1')),
        ),
      ),
    );

    testWidgets('"Buy again" is new when nothing of the lost one is left', (
      WidgetTester tester,
    ) async {
      await openOrder(tester);
      server.lose(1);
      await tester.tap(find.text('Buy again'));
      await tester.pumpAndSettle();
      expect(server.bag, <String, int>{'p-ordered': 1});

      server.bag.clear(); // ordered on another phone
      await tester.tap(find.text('Buy again'));
      await tester.pumpAndSettle();
      // This page has no route to the bag to go on to.
      tester.takeException();
      expect(server.bag, <String, int>{'p-ordered': 1});
      expect(server.ids[2], isNot(server.ids[0]));
      await tester.pump(const Duration(seconds: 10));
    });

    testWidgets('"Buy again" after a lost answer adds the order once', (
      WidgetTester tester,
    ) async {
      await openOrder(tester);
      server.lose(1);
      await tester.tap(find.text('Buy again'));
      await tester.pumpAndSettle();
      expect(
        find.textContaining('Trying again will not add it twice.'),
        findsOneWidget,
      );

      // A second loss: this page has no route to the bag to go on to.
      server.lose(1);
      await tester.tap(find.text('Buy again'));
      await tester.pumpAndSettle();
      expect(server.posts, hasLength(2));
      expect(server.ids[0], isNotNull);
      expect(server.ids[1], server.ids[0]);
      expect(server.bag, <String, int>{'p-ordered': 1});
      await tester.pump(const Duration(seconds: 10));
    });
  });

  group('prescriptions', () {
    test('typed-in values saved again are stored once', () async {
      final RepeatServer server = RepeatServer();
      final LensPowerRepository repo = LensPowerRepository(server.client());
      const ManualPowerInput input = ManualPowerInput(
        sphereRight: -1.25,
        sphereLeft: -1,
        pd: 62,
      );
      server.lose(1);
      await expectLater(repo.saveManual(input), throwsA(isA<ApiException>()));
      expect((await repo.saveManual(input)).id, 'rx-1');
      expect(server.ids[1], server.ids[0]);

      // Other values are another prescription.
      server.lose(1);
      await expectLater(repo.saveManual(input), throwsA(isA<ApiException>()));
      const ManualPowerInput other = ManualPowerInput(
        sphereRight: -2,
        sphereLeft: -1,
        pd: 62,
      );
      expect((await repo.saveManual(other)).id, 'rx-3');
    });

    test('a scan goes out under the id it is given', () async {
      final Directory dir = await Directory.systemTemp.createTemp('rx-id-test');
      addTearDown(() => dir.delete(recursive: true));
      final File file = File('${dir.path}/card.jpg')
        ..writeAsBytesSync(<int>[0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4]);
      final ScanFile scan = ScanFile(
        path: file.path,
        bytes: 8,
        mime: ScanMime.jpeg,
        fromCamera: true,
      );
      final RepeatServer server = RepeatServer();
      final PrescriptionsRepository repo = PrescriptionsRepository(
        server.client(),
      );
      Future<String> send(String id) async =>
          (await repo.upload(scan: scan, requestId: id)).id;

      server.lose(1);
      await expectLater(send('job-0001'), throwsA(isA<ApiException>()));
      expect(await send('job-0001'), 'rx-1');
      expect(await send('job-0002'), 'rx-2');
      expect(server.posts.first.path, endsWith('/prescriptions/upload'));
      expect(server.ids, <String>['job-0001', 'job-0001', 'job-0002']);
    });
  });
}
