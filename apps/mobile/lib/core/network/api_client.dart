import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart'
    show
        TargetPlatform,
        ValueListenable,
        ValueNotifier,
        defaultTargetPlatform,
        visibleForTesting;
import 'package:package_info_plus/package_info_plus.dart';

import '../env/app_env.dart';
import 'api_exception.dart';
import 'auth_interceptor.dart';

/// The channel this build reports in `X-Optex-Client`: `ios`, `android`, or
/// `other` for anything else (a desktop dev run).
///
/// The API attributes an order to this (SPEC-11 B-2 — it is how "share of
/// orders placed in-app" is measured), and recognises exactly `ios` and
/// `android`; everything else is counted as web. It names the platform rather
/// than the framework because the framework cannot tell the two stores apart.
String clientChannelFor(TargetPlatform platform) => switch (platform) {
  TargetPlatform.iOS => 'ios',
  TargetPlatform.android => 'android',
  _ => 'other',
};

/// The single HTTP entry point to the OPTEX API.
///
/// Every feature goes through this class. It owns base URL, timeouts, auth,
/// the client-version header and error normalisation, so no feature has to
/// reimplement them — and so there is one place to change when the contract
/// moves (SPEC-11 §9).
class ApiClient {
  ApiClient({required TokenProvider tokens}) {
    final BaseOptions options = BaseOptions(
      baseUrl: AppEnv.apiBaseUrl,
      connectTimeout: const Duration(seconds: 15),
      receiveTimeout: const Duration(seconds: 30),
      sendTimeout: const Duration(
        seconds: 60,
      ), // generous: prescription uploads
      headers: <String, dynamic>{
        'Accept': 'application/json',
        // Set here rather than in [attachClientVersion]: the platform is known
        // synchronously, and order attribution must not depend on a version
        // lookup that can fail.
        'X-Optex-Client': clientChannelFor(defaultTargetPlatform),
      },
      // Let non-2xx through to the interceptor chain rather than throwing
      // before AuthInterceptor gets a chance to refresh on 401.
      validateStatus: (int? status) => status != null && status < 400,
    );

    _retryClient = Dio(options);
    _dio = Dio(options);
    _dio.interceptors.add(AuthInterceptor(tokens, _retryClient));
  }

  late final Dio _dio;
  late final Dio _retryClient;

  Dio get raw => _dio;

  /// How long an answer may take before the customer is told that it is slow.
  static const Duration slowAfter = Duration(seconds: 8);

  /// True while an answer is overdue. Every page would otherwise show nothing
  /// but its grey loading boxes for up to a minute: the server sleeps when idle
  /// and needs most of that to wake.
  ValueListenable<bool> get slow => _slow;
  final ValueNotifier<bool> _slow = ValueNotifier<bool>(false);
  int _overdue = 0;

  /// Runs [request], and says when its answer is overdue.
  Future<T> _watched<T>(Future<T> Function() request) async {
    bool counted = false;
    void count() {
      counted = true;
      _overdue++;
      _slow.value = true;
    }

    // Already slow: this one is the next try, or waits for the same server.
    final Timer? timer = _slow.value ? null : Timer(slowAfter, count);
    if (timer == null) count();
    try {
      return await request();
    } finally {
      timer?.cancel();
      if (counted) {
        _overdue--;
        // A beat later, so the strip does not blink between a failed try and
        // the automatic second one ([loadRetry] waits 0.6 seconds).
        Timer(const Duration(seconds: 1), () {
          if (_overdue == 0) _slow.value = false;
        });
      }
    }
  }

  /// Sends all traffic, with and without a session, to [adapter]. For tests.
  @visibleForTesting
  set httpClientAdapter(HttpClientAdapter adapter) {
    _dio.httpClientAdapter = adapter;
    _retryClient.httpClientAdapter = adapter;
  }

  /// The client for a call: [_retryClient], which has no interceptor, for one
  /// that carries no session (sign-in, sign-up, reset, refresh).
  ///
  /// Not only tidiness. [AuthInterceptor] handles one failure at a time, and
  /// while it waits for `/auth/refresh` a failure of that very call would
  /// queue behind it, each waiting for the other for good. The app then never
  /// got past its launch screen once a saved session could not be renewed.
  Dio _client(bool auth) => auth ? _dio : _retryClient;

  /// Stamps every request with the client version, per SPEC-11 §9.
  ///
  /// This is what makes a future breaking change surviveable: the API logs it
  /// as `clientVersion`, so the live version spread is readable *before*
  /// deciding whether to force an upgrade, rather than guessed. Called once at
  /// startup.
  ///
  /// Only the version is attached here. `X-Optex-Client` (the channel) is
  /// already on every request from construction.
  Future<void> attachClientVersion() async {
    try {
      final PackageInfo info = await PackageInfo.fromPlatform();
      final String header = '${info.version}+${info.buildNumber}';
      for (final Dio client in <Dio>[_dio, _retryClient]) {
        client.options.headers['X-Optex-Client-Version'] = header;
      }
    } catch (_) {
      // Telemetry only — never block startup because version lookup failed.
    }
  }

  Future<T> get<T>(
    String path, {
    Map<String, dynamic>? query,
    bool auth = true,
  }) => _send<T>(
    () =>
        _client(auth)
            .get<T>(path, queryParameters: _clean(query), options: _opts(auth)),
  );

  Future<T> post<T>(String path, {Object? body, bool auth = true}) => _send<T>(
    () => _client(auth).post<T>(path, data: body, options: _opts(auth)),
    watched: !_unseen.contains(path),
  );

  Future<T> patch<T>(String path, {Object? body, bool auth = true}) => _send<T>(
    () => _client(auth).patch<T>(path, data: body, options: _opts(auth)),
  );

  Future<T> delete<T>(String path, {Object? body, bool auth = true}) =>
      _send<T>(
        () => _client(auth).delete<T>(path, data: body, options: _opts(auth)),
      );

  Future<T> upload<T>(
    String path, {
    required FormData form,
    void Function(int sent, int total)? onProgress,
  }) => _send<T>(
    () => _dio.post<T>(
      path,
      data: form,
      onSendProgress: onProgress,
      options: _opts(true),
    ),
    // It shows its own progress, and a big photo is not a slow server.
    watched: false,
  );

  Options _opts(bool auth) =>
      Options(extra: <String, dynamic>{if (!auth) 'skipAuth': true});

  /// Drops null query values. Dio serialises them as empty strings, which the
  /// API's `ValidationPipe` rejects as present-but-invalid rather than absent —
  /// an easy way to turn an optional filter into a 400.
  Map<String, dynamic>? _clean(Map<String, dynamic>? query) {
    if (query == null) return null;
    final Map<String, dynamic> out = <String, dynamic>{};
    query.forEach((String k, dynamic v) {
      if (v != null) out[k] = v;
    });
    return out.isEmpty ? null : out;
  }

  /// Calls that nobody waits for on screen.
  static const Set<String> _unseen = <String>{
    '/auth/logout',
    '/devices',
    '/devices/deregister',
  };

  Future<T> _send<T>(
    Future<Response<T>> Function() request, {
    bool watched = true,
  }) async {
    try {
      final Response<T> res = await (watched ? _watched(request) : request());
      return res.data as T;
    } catch (error, stack) {
      // Includes an answer that is not the JSON we expect, such as a hosting
      // page in place of the API.
      throw ApiException.from(error, stack);
    }
  }
}
