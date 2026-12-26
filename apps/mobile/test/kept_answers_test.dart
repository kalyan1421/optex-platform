import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/models/paginated.dart';
import 'package:optex_mobile/core/network/api_client.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/features/account/ui/widgets/validators.dart';
import 'package:optex_mobile/features/engagement/data/offline_cache.dart';
import 'package:optex_mobile/features/orders/data/orders_repository.dart';
import 'package:optex_mobile/features/orders/domain/order.dart';
import 'package:optex_mobile/features/support/whatsapp.dart';

/// Answers the app keeps: whose they are, and for how long.
class _Api extends Fake implements ApiClient {
  /// Null: no connection.
  List<String>? orders;

  @override
  Future<T> get<T>(
    String path, {
    Map<String, dynamic>? query,
    bool auth = true,
    dynamic options,
    dynamic cancelToken,
  }) async {
    final List<String>? ids = orders;
    if (ids == null) {
      throw const ApiException(
        message: ApiException.unreachable,
        isNetwork: true,
      );
    }
    return <String, dynamic>{
      'data': <Map<String, dynamic>>[
        for (final String id in ids)
          <String, dynamic>{
            'id': id,
            'orderNumber': id,
            'status': 'processing',
            'paymentStatus': 'paid',
            'paymentMethod': 'mpesa',
            'totalKes': 100,
          },
      ],
      'page': 1,
      'pageSize': 20,
      'total': ids.length,
    } as T;
  }
}

class _Memory extends Fake implements OfflineCache {
  final Map<String, CachedDocument> saved = <String, CachedDocument>{};

  @override
  Future<CachedDocument?> read(String key, {required Duration maxAge}) async =>
      saved[key];

  @override
  Future<void> write(String key, Map<String, dynamic> value) async =>
      saved[key] = CachedDocument(
        key: key,
        value: value,
        storedAt: DateTime.now(),
      );
}

class _Support extends Fake implements SupportContactRepository {
  bool up = false;
  int asked = 0;

  @override
  Future<String?> whatsappNumber() async {
    asked++;
    if (!up) throw const ApiException(message: 'down', statusCode: 503);
    return '254700000000';
  }
}

void main() {
  test('offline, a customer sees their own saved orders and never those of '
      'the last one', () async {
    final _Api api = _Api()..orders = <String>["ann's order"];
    final _Memory memory = _Memory();
    String? customer = 'ann';
    final OrdersRepository repo = OrdersRepository(
      api,
      cache: memory,
      customer: () => customer,
    );
    await repo.list();

    api.orders = null;
    final Paginated<OrderSummary> kept = await repo.list();
    expect(kept.items.single.id, "ann's order");

    customer = 'ben';
    await expectLater(repo.list(), throwsA(isA<ApiException>()));
    customer = null;
    await expectLater(repo.list(), throwsA(isA<ApiException>()));
  });

  test('nothing is saved while nobody is signed in', () async {
    final _Memory memory = _Memory();
    await OrdersRepository(
      _Api()..orders = <String>['o1'],
      cache: memory,
      customer: () => null,
    ).list();
    expect(memory.saved, isEmpty);
  });

  test('the WhatsApp number is asked for again after a failure, and only '
      'then', () async {
    final _Support support = _Support();
    final ProviderContainer c = ProviderContainer(
      overrides: [supportContactRepositoryProvider.overrideWithValue(support)],
    );
    addTearDown(c.dispose);

    /// One screen with the button, opened and left again.
    Future<String?> visit() async {
      final ProviderSubscription<AsyncValue<String?>> page = c.listen(
        whatsappNumberProvider,
        (_, _) {},
      );
      final String? number = await c.read(whatsappNumberProvider.future);
      page.close();
      await c.pump();
      return number;
    }

    expect(await visit(), isNull);
    support.up = true;
    expect(await visit(), '254700000000');
    expect(await visit(), '254700000000');
    expect(support.asked, 2);
  });

  test('a delivery phone has to be a number somebody can ring', () {
    for (final String ok in <String>[
      '0712345678',
      '+254 712 345 678',
      '020 222 3344',
      '+44 (0)20 7946 0958',
    ]) {
      expect(Validators.addressPhone(ok), isNull, reason: ok);
    }
    for (final String bad in <String>[
      '',
      'abcdefgh',
      '07-------',
      'call me 0712345678',
    ]) {
      expect(Validators.addressPhone(bad), isNotNull, reason: bad);
    }
    expect(Validators.optionalPhone(' '), isNull);
    expect(Validators.optionalPhone('abcdefgh'), isNotNull);
  });
}
