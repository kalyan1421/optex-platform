import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/auth/auth_models.dart';
import 'package:optex_mobile/core/network/api_client.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/core/storage/secure_store.dart';
import 'package:optex_mobile/features/account/state/account_providers.dart';
import 'package:optex_mobile/features/account/state/wishlist_providers.dart';
import 'package:optex_mobile/features/engagement/state/notifications_providers.dart';
import 'package:optex_mobile/features/orders/state/orders_providers.dart';

/// The session as the whole app sees it: the real interceptor, session manager
/// and auth controller, with only the network and the phone's storage faked.
void main() {
  late _Server server;
  late _Store store;
  late ProviderContainer c;

  Future<void> start({String? saved}) async {
    server = _Server();
    store = _Store();
    if (saved != null) {
      store.values['a'] = tokenFor(saved);
      store.values['r'] = 'refresh-$saved';
    }
    c = ProviderContainer(
      retry: (_, _) => null,
      overrides: [secureStoreProvider.overrideWithValue(store)],
    );
    addTearDown(c.dispose);
    final ApiClient api = c.read(apiClientProvider);
    api.httpClientAdapter = server;
    final manager = c.read(sessionManagerProvider);
    manager.refresher = c.read(authRepositoryProvider).refresh;
    manager.onExpired = () async =>
        c.read(authControllerProvider.notifier).markSignedOut();
    await c.read(authControllerProvider.notifier).restore();
  }

  AuthState auth() => c.read(authControllerProvider);

  /// Long enough for every fake answer, far too short for a real hang.
  Future<T> soon<T>(Future<T> f) => f.timeout(const Duration(seconds: 2));

  Future<void> settle() => pumpEventQueue(times: 60);

  test('the app starts signed in without waiting for the server', () async {
    final _Server silent = _Server()..hang = true;
    server = silent;
    store = _Store()
      ..values['a'] = tokenFor('ann')
      ..values['r'] = 'refresh-ann';
    c = ProviderContainer(
      overrides: [secureStoreProvider.overrideWithValue(store)],
    );
    addTearDown(c.dispose);
    c.read(apiClientProvider).httpClientAdapter = silent;

    await soon(c.read(authControllerProvider.notifier).restore());

    expect(auth().isAuthenticated, isTrue);
    expect(auth().user?.id, 'ann');
    expect(auth().user?.fullName, 'Name ann');
  });

  test('a session that cannot be renewed ends, and nothing hangs', () async {
    await start(saved: 'ann');
    server
      ..expired.add('ann')
      ..refreshStatus = 401;

    await expectLater(
      soon(c.read(apiClientProvider).get<dynamic>('/orders')),
      throwsA(
        isA<ApiException>().having((e) => e.statusCode, 'statusCode', 401),
      ),
    );
    expect(auth().isAuthenticated, isFalse);
    expect(auth().expired, isTrue);
    expect(store.values, isEmpty);

    // And the next attempt gets its answer.
    server.loginStatus = 401;
    await expectLater(
      soon(c.read(authControllerProvider.notifier).login('a@b.test', 'wrong')),
      throwsA(isA<ApiException>()),
    );
  });

  for (final int status in <int>[503, 429, 0]) {
    test('renewal answered $status: still signed in, and told why', () async {
      await start(saved: 'ann');
      server
        ..expired.add('ann')
        ..refreshStatus = status;

      Object? error;
      try {
        await soon(c.read(apiClientProvider).get<dynamic>('/orders'));
      } catch (e) {
        error = e;
      }
      expect(error, isA<ApiException>());
      expect((error! as ApiException).statusCode, status == 0 ? null : status);
      expect((error as ApiException).isNetwork, status == 0);
      expect(auth().isAuthenticated, isTrue);
      expect(store.values, isNotEmpty);
    });
  }

  test('an expired token is renewed once for many requests', () async {
    await start(saved: 'ann');
    await settle();
    server.expired.add('ann');

    await soon(
      Future.wait(<Future<dynamic>>[
        for (int i = 0; i < 4; i++)
          c.read(apiClientProvider).get<dynamic>('/orders'),
      ]),
    );
    expect(server.count('/auth/refresh'), 1);
    expect(auth().isAuthenticated, isTrue);
  });

  test('signing in knows the customer at once, name included', () async {
    await start();
    expect(auth().isAuthenticated, isFalse);
    server.nextLogin = 'ben';
    await soon(c.read(authControllerProvider.notifier).login('b@b.test', 'x'));
    expect(auth().user?.id, 'ben');
    await settle();
    // `/auth/me` sends no name. It must not wipe the one we have.
    expect(auth().user?.fullName, 'Name ben');
  });

  test('the next customer never sees the last one\'s data', () async {
    await start(saved: 'ann');
    // Every page Ann opened, left loaded.
    expect((await c.read(profileProvider.future)).fullName, 'Name ann');
    expect(
      (await c.read(ordersFeedProvider.future)).orders.single.orderNumber,
      'ann',
    );
    expect((await c.read(addressesProvider.future)).single.id, 'ann');
    expect((await c.read(wishlistProvider.future)).single.productId, 'ann');
    expect(await c.read(unreadCountProvider.future), 'ann'.length);

    await c.read(authControllerProvider.notifier).logout();
    server.nextLogin = 'benjamin';
    await soon(c.read(authControllerProvider.notifier).login('b@b.test', 'x'));

    // The very first look, before anything has loaded.
    expect(c.read(profileProvider).ownValue, isNull);
    expect(c.read(unreadCountProvider).ownValue, isNull);
    expect(c.read(wishlistIdsProvider), isEmpty);
    expect(
      c
          .read(ordersFeedProvider)
          .when(data: (_) => 'data', error: (_, _) => 'e', loading: () => 'l'),
      'l',
    );

    expect((await c.read(profileProvider.future)).fullName, 'Name benjamin');
    expect(
      (await c.read(ordersFeedProvider.future)).orders.single.orderNumber,
      'benjamin',
    );
    expect((await c.read(addressesProvider.future)).single.id, 'benjamin');
    expect(await c.read(unreadCountProvider.future), 'benjamin'.length);
  });

  test('signed out, personal data is not even asked for', () async {
    await start();
    await expectLater(
      c.read(ordersFeedProvider.future),
      throwsA(
        isA<ApiException>().having((e) => e.isUnauthorized, '401', isTrue),
      ),
    );
    await c.read(unreadCountProvider.notifier).reload();
    expect(server.requests, isEmpty);
  });

  test('a token we cannot read is not a crash', () {
    for (final String? t in <String?>[null, '', 'x', 'a.b.c', 'a.!!.c']) {
      expect(AuthUser.fromAccessToken(t), isNull, reason: '$t');
    }
  });
}

String tokenFor(String id, {int turn = 0}) {
  String part(Object o) =>
      base64Url.encode(utf8.encode(jsonEncode(o))).replaceAll('=', '');
  return '${part(<String, Object>{'alg': 'HS256'})}.'
      '${part(<String, Object>{
        'sub': id,
        'email': '$id@example.test',
        'turn': turn,
        'user_metadata': <String, Object>{'full_name': 'Name $id'},
      })}.sig';
}

class _Store implements SecureStore {
  final Map<String, String> values = <String, String>{};

  @override
  Future<String?> readAccessToken() async => values['a'];
  @override
  Future<String?> readRefreshToken() async => values['r'];
  @override
  Future<void> saveSession({
    required String accessToken,
    required String refreshToken,
  }) async => values
    ..['a'] = accessToken
    ..['r'] = refreshToken;
  @override
  Future<void> clear() async => values.clear();

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// Answers as the API does, for whoever the bearer token says is calling.
class _Server implements HttpClientAdapter {
  final List<RequestOptions> requests = <RequestOptions>[];

  /// Customers whose first token is no longer accepted.
  final Set<String> expired = <String>{};
  int refreshStatus = 200;
  int loginStatus = 200;
  String nextLogin = 'ann';
  bool hang = false;

  int count(String path) =>
      requests.where((RequestOptions r) => r.path == path).length;

  ResponseBody _json(Object body, [int status = 200]) =>
      ResponseBody.fromString(
        jsonEncode(body),
        status,
        headers: <String, List<String>>{
          Headers.contentTypeHeader: <String>[Headers.jsonContentType],
        },
      );

  Map<String, Object?> _session(String id, {int turn = 0}) => <String, Object?>{
    'user': <String, Object?>{'id': id, 'fullName': 'Name $id'},
    'session': <String, Object?>{
      'accessToken': tokenFor(id, turn: turn),
      'refreshToken': 'refresh-$id',
      'expiresIn': 3600,
    },
  };

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<List<int>>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    if (hang) return Completer<ResponseBody>().future;
    await Future<void>.delayed(Duration.zero);
    const Map<String, Object> no = <String, Object>{'message': 'no'};
    switch (options.path) {
      case '/auth/refresh':
        if (refreshStatus == 0) {
          throw DioException.connectionError(
            requestOptions: options,
            reason: 'down',
          );
        }
        if (refreshStatus != 200) return _json(no, refreshStatus);
        final String id = ((options.data as Map)['refreshToken'] as String)
            .substring('refresh-'.length);
        return _json(_session(id, turn: 1));
      case '/auth/login':
        return loginStatus == 200
            ? _json(_session(nextLogin))
            : _json(no, loginStatus);
      case '/auth/logout':
        return _json(<String, Object>{});
    }
    final String token = (options.headers['Authorization'] as String? ?? '')
        .replaceFirst('Bearer ', '');
    final String? id = AuthUser.fromAccessToken(token)?.id;
    if (id == null || (expired.contains(id) && token == tokenFor(id))) {
      return _json(no, 401);
    }
    return switch (options.path) {
      '/auth/me' => _json(<String, Object?>{'id': id, 'fullName': null}),
      '/me' => _json(<String, Object?>{'id': id, 'full_name': 'Name $id'}),
      '/orders' => _json(<String, Object?>{
        'items': <Object>[
          <String, Object?>{
            'id': id,
            'orderNumber': id,
            'status': 'received',
            'paymentStatus': 'pending',
            'total': 1,
            'createdAt': '2026-12-25T00:00:00Z',
          },
        ],
        'total': 1,
        'page': 1,
        'pageSize': 20,
      }),
      '/notifications/unread-count' => _json(<String, Object>{
        'count': id.length,
      }),
      _ when options.path.endsWith('addresses') => _json(<Object>[
        <String, Object?>{
          'id': id,
          'fullName': 'x',
          'phone': '1',
          'line1': id,
          'city': 'Nairobi',
          'isDefault': true,
        },
      ]),
      _ when options.path.endsWith('wishlist') => _json(<Object>[
        <String, Object?>{'productId': id, 'createdAt': '2026-12-25T00:00:00Z'},
      ]),
      _ => _json(no, 404),
    };
  }

  @override
  void close({bool force = false}) {}
}
