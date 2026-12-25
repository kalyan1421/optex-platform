import 'dart:developer' as developer;

import 'package:dio/dio.dart';

/// A failure from the OPTEX API, normalised into something the UI can render.
///
/// The API returns NestJS's standard error envelope, where `message` is either
/// a string or an array of validation strings. Feature code should show
/// [message] directly: it is written server-side and is already customer-safe.
class ApiException implements Exception {
  const ApiException({
    required this.message,
    this.statusCode,
    this.code,
    this.isNetwork = false,
  });

  /// Turns anything a server call can throw into something the screen can show.
  ///
  /// Most failures already are an [ApiException]. The rest are faults nobody
  /// planned for (an answer in an unexpected shape, a plugin error). A handler
  /// that only caught [ApiException] dropped those without a word: the button
  /// stopped spinning and the customer was told nothing. They now get a
  /// general message, and [onUnexpected] gets the real error.
  factory ApiException.from(Object error, StackTrace stack) {
    if (error is ApiException) return error;
    if (error is DioException) return ApiException.fromDio(error);
    onUnexpected?.call(error, stack);
    developer.log(
      'Unexpected error behind a customer action',
      name: 'optex.api',
      error: error,
      stackTrace: stack,
    );
    return const ApiException(message: generic);
  }

  /// Receives every error [ApiException.from] had to replace. Set by crash
  /// reporting, so a silent fault still reaches the dashboard.
  static void Function(Object error, StackTrace stack)? onUnexpected;

  /// Said when there is nothing better to say.
  static const String generic = 'Something went wrong. Please try again.';

  final String message;
  final int? statusCode;
  final String? code;
  final bool isNetwork;

  bool get isUnauthorized => statusCode == 401;
  bool get isForbidden => statusCode == 403;
  bool get isNotFound => statusCode == 404;

  /// True when retrying might plausibly succeed. Drives "Try again" affordances.
  bool get isRetryable =>
      isNetwork || (statusCode != null && statusCode! >= 500);

  factory ApiException.fromDio(DioException e) {
    // Already worked out further down, see AuthInterceptor.
    final Object? cause = e.error;
    if (cause is ApiException) return cause;

    switch (e.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
        return const ApiException(
          message:
              'The connection timed out. Check your network and try again.',
          isNetwork: true,
        );
      case DioExceptionType.connectionError:
        return const ApiException(
          message: "Can't reach OPTEX. Check your internet connection.",
          isNetwork: true,
        );
      case DioExceptionType.cancel:
        return const ApiException(message: 'Request cancelled.');
      default:
        break;
    }

    final Response<dynamic>? res = e.response;
    return ApiException(
      message: _extractMessage(res?.data) ?? generic,
      statusCode: res?.statusCode,
      code: _extractCode(res?.data),
    );
  }

  /// The stable machine-readable code (C7), e.g. `OPEN_ORDERS`,
  /// `ORDER_NOT_PAYABLE`. Clients branch on this, never on message text.
  /// Older envelopes only carried `error`, so that is the fallback.
  static String? _extractCode(dynamic data) {
    if (data is! Map) return null;
    final dynamic code = data['code'] ?? data['error'];
    return code is String && code.isNotEmpty ? code : null;
  }

  /// Stable error codes this app branches on (API contract C7).
  static const String openOrders = 'OPEN_ORDERS';
  static const String orderNotPayable = 'ORDER_NOT_PAYABLE';
  static const String tooManyPendingOrders = 'TOO_MANY_PENDING_ORDERS';

  /// NestJS sends `message` as a string for thrown exceptions and as a string
  /// array for `ValidationPipe` failures. Both reach the user as one line.
  static String? _extractMessage(dynamic data) {
    if (data is Map) {
      final dynamic m = data['message'] ?? data['error'];
      if (m is String && m.trim().isNotEmpty) return m;
      if (m is List && m.isNotEmpty) {
        return m.map((e) => e.toString()).join('\n');
      }
    }
    if (data is String && data.trim().isNotEmpty && data.length < 300) {
      return data;
    }
    return null;
  }

  @override
  String toString() => 'ApiException($statusCode): $message';
}
