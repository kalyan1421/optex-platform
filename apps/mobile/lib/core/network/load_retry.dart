import 'api_exception.dart';

/// How often a page's data is fetched again on its own after a failure: once,
/// and only when a second try could help (no connection, or a server fault).
///
/// Set on the app's `ProviderContainer`. Without it Riverpod retries every
/// failure ten times with growing gaps and reports "loading" throughout, so a
/// page that was never going to load (deleted, not allowed) showed a loading
/// animation for 38 seconds before it said anything. After this one retry the
/// page shows the message and its "Try again" button.
Duration? loadRetry(int retryCount, Object error) {
  if (retryCount >= 1) return null;
  if (error is! ApiException || !error.isRetryable) return null;
  // "Too many requests" asks us to wait a minute, not to ask again at once.
  if (error.statusCode == 429) return null;
  return const Duration(milliseconds: 600);
}
