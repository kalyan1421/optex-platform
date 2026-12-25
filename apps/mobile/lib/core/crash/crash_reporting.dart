import 'dart:developer' as developer;

import 'package:firebase_crashlytics/firebase_crashlytics.dart';
import 'package:flutter/foundation.dart';

import '../../features/engagement/data/firebase_bootstrap.dart';
import '../network/api_exception.dart';

/// Wires Firebase Crashlytics into Flutter's two error funnels.
///
/// * `FlutterError.onError` — errors raised inside the framework (build,
///   layout, paint, gesture callbacks).
/// * `PlatformDispatcher.instance.onError` — uncaught async errors that never
///   reach the framework.
///
/// Three rules:
///
/// 1. **Never breaks startup.** Firebase may be unconfigured (no options file,
///    a test host), in which case this does nothing. Any failure is logged and
///    swallowed.
/// 2. **Collects nothing in debug.** Collection is disabled and the default
///    handlers stay in place, so a developer still sees red screens and console
///    stacks instead of errors vanishing into a dashboard.
/// 3. Called once, from `main`, after `WidgetsFlutterBinding.ensureInitialized`.
Future<void> initCrashReporting() async {
  try {
    final bool firebaseUp = await FirebaseBootstrap.ensureInitialized();
    if (!firebaseUp) return;

    final FirebaseCrashlytics crashlytics = FirebaseCrashlytics.instance;
    // Never call setUserIdentifier or attach an email/id: the store privacy
    // labels declare crash data as NOT linked to the user.
    await crashlytics.setCrashlyticsCollectionEnabled(!kDebugMode);
    if (kDebugMode) return;

    FlutterError.onError = crashlytics.recordFlutterFatalError;
    ApiException.onUnexpected = (Object error, StackTrace stack) =>
        crashlytics.recordError(error, stack);
    PlatformDispatcher.instance.onError = (Object error, StackTrace stack) {
      crashlytics.recordError(error, stack, fatal: true);
      return true;
    };
  } catch (error) {
    developer.log(
      'Crash reporting unavailable for this launch: $error',
      name: 'optex.crash',
    );
  }
}
