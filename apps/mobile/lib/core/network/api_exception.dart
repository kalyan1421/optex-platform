import 'dart:developer' as developer;

import 'package:dio/dio.dart';

/// A failure from the OPTEX API, normalised into something the UI can render.
///
/// The API returns NestJS's standard error envelope, where `message` is either
/// a string or an array of validation strings. Feature code should show
/// [message] directly: text that was not written for a person (a crash, a
/// proxy's error page, the rate limiter) has already been replaced here.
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

  /// Said when no answer came back at all.
  static const String unreachable =
      "Can't reach OPTEX. Check your internet connection.";

  /// Said when the server's own limit was hit. Its text is
  /// "ThrottlerException: Too Many Requests".
  static const String tooMany =
      'Too many attempts in a short time. Please wait a minute and try again.';

  /// Said when an id in a link is not one the server could ever have made. Its
  /// text is "Validation failed (uuid is expected)".
  static const String badLink =
      'We could not find that. The link may be incomplete or out of date.';

  final String message;
  final int? statusCode;
  final String? code;
  final bool isNetwork;

  bool get isUnauthorized => statusCode == 401;
  bool get isForbidden => statusCode == 403;
  bool get isNotFound => statusCode == 404;

  /// True when retrying might plausibly succeed. Drives "Try again" affordances.
  ///
  /// Only a refusal (4xx) is final. No status at all means the answer was lost
  /// or was not ours (a Wi-Fi sign-in page), which is worth another go, and so
  /// is a rate limit once the minute is up.
  bool get isRetryable =>
      isNetwork ||
      statusCode == null ||
      statusCode! >= 500 ||
      statusCode == 408 ||
      statusCode == 429;

  /// True when the request may have been carried out although it "failed": the
  /// answer was lost, or a gateway gave up waiting for it. Anything that must
  /// not happen twice (an order, a booking, a payment) has to ask the server
  /// what happened before it is sent again.
  bool get outcomeUnknown =>
      isNetwork || statusCode == null || statusCode! >= 500;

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
        return const ApiException(message: unreachable, isNetwork: true);
      case DioExceptionType.cancel:
        return const ApiException(message: 'Request cancelled.');
      default:
        break;
    }

    final Response<dynamic>? res = e.response;
    // The connection dropped part-way (reset by the network, a bad
    // certificate on public Wi-Fi). There is no answer to read.
    if (res == null) {
      return const ApiException(message: unreachable, isNetwork: true);
    }
    return ApiException(
      message: _messageFor(res.statusCode, _extractMessage(res.data)),
      statusCode: res.statusCode,
      code: _extractCode(res.data),
    );
  }

  /// The server's own [text] when it was written for a customer, else ours.
  ///
  /// It is for refusals (4xx) and for 503, which the API only answers in its
  /// own words. Every other 5xx is a crash or a gateway talking.
  static String _messageFor(int? status, String? text) {
    if (status == 429 && (text == null || text.startsWith('Throttler'))) {
      return tooMany;
    }
    if (text == null) return generic;
    if (text.startsWith('Validation failed (')) return badLink;
    final bool ours =
        status != null && ((status >= 400 && status < 500) || status == 503);
    return ours ? text : generic;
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

  /// The provider turned the request down or was never reached: nothing was
  /// charged.
  static const String paymentNotStarted = 'PAYMENT_NOT_STARTED';

  /// M-Pesa did not answer in time: a prompt may still be on its way.
  static const String paymentOutcomeUnknown = 'PAYMENT_OUTCOME_UNKNOWN';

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
    // Plain text or HTML is a proxy speaking, never the API.
    return null;
  }

  @override
  String toString() => 'ApiException($statusCode): $message';
}
