import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/network/api_exception.dart';

ApiException _answer(int status, Object? body) {
  final RequestOptions request = RequestOptions(path: '/orders');
  return ApiException.fromDio(
    DioException(
      requestOptions: request,
      type: DioExceptionType.badResponse,
      response: Response<Object?>(
        requestOptions: request,
        statusCode: status,
        data: body,
      ),
    ),
  );
}

Map<String, Object?> _body(int status, Object message) => <String, Object?>{
  'statusCode': status,
  'message': message,
};

void main() {
  group('what the customer reads', () {
    test('a refusal is shown in the shop’s own words', () {
      expect(_answer(409, _body(409, 'Only 2 left.')).message, 'Only 2 left.');
      expect(
        _answer(503, _body(503, 'We could not send your message.')).message,
        'We could not send your message.',
      );
    });

    test('a crash is not', () {
      expect(
        _answer(500, _body(500, 'Internal server error')).message,
        ApiException.generic,
      );
    });

    test('a proxy page or plain text is not', () {
      expect(
        _answer(502, '<html><h1>502 Bad Gateway</h1></html>').message,
        ApiException.generic,
      );
      expect(_answer(404, 'no such app').message, ApiException.generic);
    });

    test('the rate limiter’s own text is replaced, a written one is kept', () {
      expect(
        _answer(
          429,
          _body(429, 'ThrottlerException: Too Many Requests'),
        ).message,
        ApiException.tooMany,
      );
      expect(
        _answer(429, _body(429, 'You can send 5 messages an hour.')).message,
        'You can send 5 messages an hour.',
      );
    });

    test('a broken id in a link does not talk about uuids', () {
      expect(
        _answer(
          400,
          _body(400, 'Validation failed (uuid is expected)'),
        ).message,
        ApiException.badLink,
      );
    });

    test('a connection cut part-way reads as a connection problem', () {
      final ApiException e = ApiException.fromDio(
        DioException(
          requestOptions: RequestOptions(path: '/orders'),
          error: const FormatException('Connection reset by peer'),
        ),
      );
      expect(e.message, ApiException.unreachable);
      expect(e.isNetwork, isTrue);
    });
  });

  group('trying again', () {
    test('is offered for everything but a refusal', () {
      expect(_answer(500, null).isRetryable, isTrue);
      expect(_answer(429, null).isRetryable, isTrue);
      expect(
        const ApiException(message: ApiException.generic).isRetryable,
        isTrue,
      );
      expect(_answer(404, null).isRetryable, isFalse);
      expect(_answer(409, null).isRetryable, isFalse);
    });

    test('knows when a request may have gone through after all', () {
      expect(
        const ApiException(message: 'x', isNetwork: true).outcomeUnknown,
        isTrue,
      );
      expect(_answer(504, null).outcomeUnknown, isTrue);
      expect(_answer(400, null).outcomeUnknown, isFalse);
      expect(_answer(409, null).outcomeUnknown, isFalse);
    });
  });
}
