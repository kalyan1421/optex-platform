import 'dart:async';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show SystemChrome;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/auth/auth_repository.dart';
import 'package:optex_mobile/core/network/api_client.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/features/engagement/state/connectivity_providers.dart';
import 'package:optex_mobile/features/engagement/ui/widgets/offline_banner.dart';

import 'support/fake_http.dart';

/// Never answers until told to.
class _Hanging implements HttpClientAdapter {
  final List<Completer<ResponseBody>> waiting = <Completer<ResponseBody>>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) {
    waiting.add(Completer<ResponseBody>());
    return waiting.last.future;
  }

  void answer() => waiting
      .removeAt(0)
      .complete(
        ResponseBody.fromString(
          '{}',
          200,
          headers: <String, List<String>>{
            Headers.contentTypeHeader: <String>[Headers.jsonContentType],
          },
        ),
      );

  void fail() => waiting
      .removeAt(0)
      .completeError(
        DioException.connectionError(
          requestOptions: RequestOptions(),
          reason: 'test',
        ),
      );

  @override
  void close({bool force = false}) {}
}

/// The server sleeps when idle and needs up to a minute to wake. Pages showed
/// only their grey boxes until then.
void main() {
  const String words = 'This is taking longer than usual. Still trying…';
  late _Hanging server;
  late ApiClient api;

  setUp(() {
    server = _Hanging();
    api = ApiClient(tokens: NoTokens())..httpClientAdapter = server;
  });

  Future<void> show(WidgetTester t, {bool offline = false}) => t.pumpWidget(
    ProviderScope(
      overrides: [
        apiClientProvider.overrideWithValue(api),
        isOfflineProvider.overrideWithValue(offline),
      ],
      child: const MaterialApp(home: Scaffold(body: OfflineBanner())),
    ),
  );

  testWidgets('an overdue answer is said, and gone once it came', (t) async {
    await show(t);
    unawaited(api.get<dynamic>('/orders'));
    await t.pump(const Duration(seconds: 7));
    expect(find.text(words), findsNothing);
    await t.pump(const Duration(seconds: 2));
    await t.pump();
    expect(find.text(words), findsOneWidget);
    // It is navy up to the top edge: dark status icons could not be read.
    expect(SystemChrome.latestStyle?.statusBarIconBrightness, Brightness.light);

    server.answer();
    await t.pump();
    await t.pump(const Duration(seconds: 2));
    await t.pump();
    expect(find.text(words), findsNothing);
  });

  testWidgets('it stays up between a failed try and the next', (t) async {
    await show(t);
    unawaited(api.get<dynamic>('/orders').catchError((Object _) => null));
    await t.pump(const Duration(seconds: 9));
    server.fail();
    await t.pump(const Duration(milliseconds: 600));
    unawaited(api.get<dynamic>('/orders'));
    for (int i = 0; i < 6; i++) {
      await t.pump(const Duration(milliseconds: 500));
      expect(find.text(words), findsOneWidget);
    }
    server.answer();
    await t.pump(const Duration(seconds: 2));
    await t.pump();
    expect(find.text(words), findsNothing);
  });

  testWidgets('an offline phone is told that instead', (t) async {
    await show(t, offline: true);
    unawaited(api.get<dynamic>('/orders'));
    await t.pump(const Duration(seconds: 9));
    await t.pump();
    expect(find.text(words), findsNothing);
    expect(find.textContaining("You're offline"), findsOneWidget);
    server.answer();
    await t.pump(const Duration(seconds: 2));
  });

  testWidgets('sign-out gives a hanging server five seconds, unseen', (
    t,
  ) async {
    await show(t);
    bool done = false;
    unawaited(
      AuthRepository(api).logout().then((_) => done = true, onError: (_) {}),
    );
    await t.pump(const Duration(seconds: 4));
    expect(done, isFalse);
    await t.pump(const Duration(seconds: 2));
    await t.pump();
    expect(done, isTrue);
    await t.pump(const Duration(seconds: 10));
    expect(find.text(words), findsNothing);
    server.fail();
    await t.pump(const Duration(seconds: 2));
  });
}
