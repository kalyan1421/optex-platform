import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/core/network/load_retry.dart';

/// A page that cannot load has to say so soon. With Riverpod's own retry it
/// showed "loading" for 38 seconds and called the server eleven times.
void main() {
  Future<({int ms, int calls})> untilMessage(
    WidgetTester tester,
    Object error,
  ) async {
    int calls = 0;
    final FutureProvider<int> page = FutureProvider<int>((Ref ref) async {
      calls++;
      throw error;
    });
    await tester.pumpWidget(
      ProviderScope(
        retry: loadRetry,
        child: MaterialApp(
          home: Consumer(
            builder: (_, WidgetRef ref, _) => ref
                .watch(page)
                .when(
                  data: (_) => const Text('data'),
                  error: (_, _) => const Text('message'),
                  loading: () => const Text('loading'),
                ),
          ),
        ),
      ),
    );
    int ms = 0;
    while (find.text('message').evaluate().isEmpty && ms < 60000) {
      await tester.pump(const Duration(milliseconds: 50));
      ms += 50;
    }
    return (ms: ms, calls: calls);
  }

  testWidgets('a refusal is shown at once, and asked only once', (
    WidgetTester tester,
  ) async {
    for (final int status in <int>[400, 401, 403, 404, 409, 429]) {
      final ({int ms, int calls}) r = await untilMessage(
        tester,
        ApiException(message: 'no', statusCode: status),
      );
      expect(r.calls, 1, reason: '$status');
      expect(r.ms, lessThan(200), reason: '$status');
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('no connection or a server fault gets one more try', (
    WidgetTester tester,
  ) async {
    for (final ApiException e in const <ApiException>[
      ApiException(message: 'offline', isNetwork: true),
      ApiException(message: 'down', statusCode: 503),
    ]) {
      final ({int ms, int calls}) r = await untilMessage(tester, e);
      expect(r.calls, 2, reason: e.message);
      expect(r.ms, lessThan(1000), reason: e.message);
      await tester.pumpWidget(const SizedBox());
    }
  });
}
