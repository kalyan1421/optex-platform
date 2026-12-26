import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:optex_mobile/core/network/api_client.dart';

import 'fake_http.dart';

/// The parts of the API that do one `requestId` once (migrations 0110 and
/// 0111): the bag, "Buy again" and both ways of sending a prescription.
///
/// [lose] makes it lose answers: the work is done, and the app sees the
/// connection drop. That is what a customer's phone gets when the server was
/// slow to wake, or the signal went.
class RepeatServer implements HttpClientAdapter {
  /// Every POST that arrived, in order.
  final List<Uri> posts = <Uri>[];

  /// Units per product in the bag.
  final Map<String, int> bag = <String, int>{};

  /// Units per product in the bag with other lenses than the app asks for.
  final Map<String, int> otherLenses = <String, int>{};

  /// Whether an answer to a repeat says if it is still in the bag, which the
  /// API does since 0111.
  bool saysRepeat = true;

  /// Prescriptions stored, by request id.
  final Map<String, String> prescriptions = <String, String>{};

  final Set<String> _done = <String>{};
  int _losing = 0;

  void lose(int answers) => _losing = answers;

  /// The request ids that arrived, in order.
  List<String?> get ids =>
      posts.map((Uri u) => u.queryParameters['requestId']).toList();

  ApiClient client() => ApiClient(tokens: NoTokens())..httpClientAdapter = this;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    await requestStream?.drain<void>();
    final Uri uri = options.uri;
    final String path = uri.path.replaceFirst('/api', '');
    if (options.method == 'GET') return _json(_cart());
    if (options.method == 'PATCH') {
      final Map<String, dynamic> body = options.data as Map<String, dynamic>;
      bag[uri.pathSegments.last] = body['quantity'] as int;
      return _json(_cart());
    }

    posts.add(uri);
    final String? id = uri.queryParameters['requestId'];
    final bool isNew = id == null || _done.add(id);
    Object? answer;
    if (path == '/cart/items') {
      final Map<String, dynamic> body = options.data as Map<String, dynamic>;
      final String product = body['productId'] as String;
      if (isNew) _add(product, body['quantity'] as int);
      answer = <String, dynamic>{..._cart(), if (!isNew) ..._repeat(product)};
    } else if (path.endsWith('/reorder')) {
      if (isNew) _add('p-ordered', 1);
      answer = <String, dynamic>{
        'added': 1,
        'unavailable': <dynamic>[],
        if (!isNew) ..._repeat('p-ordered'),
      };
    } else if (path.startsWith('/prescriptions/')) {
      final String row = prescriptions.putIfAbsent(
        id ?? 'none-${posts.length}',
        () => 'rx-${prescriptions.length + 1}',
      );
      answer = <String, dynamic>{
        'id': row,
        'status': 'pending',
        'created_at': '2026-12-26T09:00:00.000Z',
      };
    }
    if (_losing > 0) {
      _losing--;
      throw DioException.connectionError(
        requestOptions: options,
        reason: 'test: the answer was lost',
      );
    }
    return _json(answer);
  }

  void _add(String product, int units) =>
      bag.update(product, (int n) => n + units, ifAbsent: () => units);

  Map<String, dynamic> _repeat(String product) => <String, dynamic>{
    if (saysRepeat)
      'repeat': <String, dynamic>{'inCart': bag.containsKey(product)},
  };

  Map<String, dynamic> _cart() {
    final List<(String, String, int)> lines = <(String, String, int)>[
      for (final MapEntry<String, int> e in bag.entries)
        (e.key, e.key, e.value),
      for (final MapEntry<String, int> e in otherLenses.entries)
        ('${e.key}-other-lenses', e.key, e.value),
    ];
    return <String, dynamic>{
      'cartId': 'c1',
      'itemCount': lines.fold<int>(0, (int sum, line) => sum + line.$3),
      'items': <Map<String, dynamic>>[
        for (final (String id, String product, int units) in lines)
          <String, dynamic>{
            'id': id,
            'productId': product,
            'quantity': units,
            'lineTotalKes': 3500 * units,
            'product': <String, dynamic>{'id': product, 'name': product},
          },
      ],
    };
  }

  ResponseBody _json(Object? body) => ResponseBody.fromString(
    jsonEncode(body),
    200,
    headers: <String, List<String>>{
      Headers.contentTypeHeader: <String>[Headers.jsonContentType],
    },
  );

  @override
  void close({bool force = false}) {}
}
