/// Build-time configuration, injected with `--dart-define`.
///
/// Nothing here is a secret: the Supabase anon key is public by design (the
/// service-role key must never reach a client), and the API base URL is
/// discoverable from any network trace. Real secrets live server-side in
/// `apps/api`, which owns every write.
///
/// Flavours are selected at build time rather than at runtime so a production
/// binary cannot be pointed at a development database by anything a user does:
///
///   flutter run --dart-define=OPTEX_ENV=dev
///   flutter build apk --dart-define=OPTEX_ENV=prod --dart-define=API_BASE_URL=...
enum Flavor { dev, staging, prod }

class AppEnv {
  const AppEnv._();

  static const String _rawFlavor = String.fromEnvironment(
    'OPTEX_ENV',
    defaultValue: 'dev',
  );

  static Flavor get flavor => switch (_rawFlavor) {
    'prod' => Flavor.prod,
    'staging' => Flavor.staging,
    _ => Flavor.dev,
  };

  static bool get isProd => flavor == Flavor.prod;

  /// The NestJS API. Routes are mounted under `/api` (see `apps/api`).
  ///
  /// The Android emulator reaches the host machine on 10.0.2.2, not localhost —
  /// a dev-only footgun that costs an hour the first time it bites.
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://10.0.2.2:1111/api',
  );

  static const String supabaseUrl = String.fromEnvironment(
    'SUPABASE_URL',
    defaultValue: 'http://10.0.2.2:54321',
  );

  static const String supabaseAnonKey = String.fromEnvironment(
    'SUPABASE_ANON_KEY',
  );

  /// OAuth client IDs for Google Sign-In.
  ///
  /// STILL EMPTY, for a narrower reason than before. The Firebase/Google Cloud
  /// project `optex-opticians` (1040067238863) now exists and both apps are
  /// registered, so **FCM push and Remote Config are configured** — but
  /// `google-services.json` comes back with `oauth_client: []`, because OAuth
  /// clients are only minted once the Google Cloud consent screen is set up.
  ///
  /// There is a second step that no amount of Firebase configuration covers:
  /// this app signs in through **Supabase's** Google provider, not Firebase
  /// Auth, so the Web client ID and secret must also be entered in the Supabase
  /// dashboard under Authentication -> Providers -> Google. Until both are
  /// done, `AuthRepository.signInWithGoogle` fails with a clear message rather
  /// than a null-pointer deep inside the plugin, and the UI disables the button.
  ///
  /// The debug keystore SHA-1 is already registered against the Android app,
  /// so debug builds will work as soon as the consent screen exists. Release
  /// needs the upload-key SHA-1, which depends on a Play Console account (Q1).
  static const String googleServerClientId = String.fromEnvironment(
    'GOOGLE_SERVER_CLIENT_ID',
  );
  static const String googleIosClientId = String.fromEnvironment(
    'GOOGLE_IOS_CLIENT_ID',
  );

  static bool get googleSignInConfigured => googleServerClientId.isNotEmpty;

  /// Whether Sign in with Apple is offered on iOS.
  ///
  /// Off by default: the button only works once the Apple Developer account
  /// exists, the `com.apple.developer.applesignin` entitlement is wired into
  /// the Runner target (see `ios/Runner/Runner.entitlements` and the README),
  /// and Supabase's Apple provider is configured. Showing it before then gives
  /// the customer a button that can only fail. Enable with
  /// `--dart-define=APPLE_SIGN_IN_ENABLED=true`.
  static const bool appleSignInEnabled = bool.fromEnvironment(
    'APPLE_SIGN_IN_ENABLED',
  );

  /// Public storefront origin (no trailing slash). Backs the legal pages, the
  /// account-deletion page, the mock-payment test screen, and relative product
  /// image paths like `/products/<slug>/front.webp` (contract C10). Defaults to the staging deployment; release builds
  /// pass the production origin with `--dart-define=OPTEX_WEB_URL=...`.
  static const String webBaseUrl = String.fromEnvironment(
    'OPTEX_WEB_URL',
    defaultValue: 'https://optex-staging.vercel.app',
  );

  /// Whether `--dart-define=OPTEX_WEB_URL=...` was passed at all. The staging
  /// default above is a convenience for dev builds only: a prod build that
  /// silently inherits it would send customers' legal, account-deletion and
  /// image links to staging, so [assertReleaseConfig] refuses it.
  static const bool webBaseUrlDefined = bool.hasEnvironment('OPTEX_WEB_URL');

  /// Everything wrong with this build's configuration for a production
  /// release. Empty means it is fine. See [prodConfigProblems].
  static List<String> get releaseProblems => prodConfigProblems(
    flavor: _rawFlavor,
    apiBaseUrl: apiBaseUrl,
    supabaseUrl: supabaseUrl,
    webBaseUrl: webBaseUrl,
    webBaseUrlDefined: webBaseUrlDefined,
  );

  /// Refuses to start a `prod` build that still points at a development host.
  ///
  /// `--dart-define` defaults are emulator addresses (`http://10.0.2.2…`), so a
  /// release built without the right defines would otherwise ship, install and
  /// then fail every request in a way that looks like an outage. Failing at
  /// startup turns that into something the person building it notices.
  static void assertReleaseConfig() {
    final List<String> problems = releaseProblems;
    if (problems.isEmpty) return;
    throw StateError(
      'OPTEX_ENV=prod build is misconfigured:\n- ${problems.join('\n- ')}',
    );
  }

  /// Resolves a product image value against [webBaseUrl]. See
  /// [resolveMediaUrl].
  static String? mediaUrl(String? raw) => resolveMediaUrl(raw);
}

/// Turns a `products.images` entry into a loadable URL.
///
/// Absolute `http(s)` URLs pass through. A value starting with `/` is served
/// by the storefront (contract C10) and is prefixed with [base]. Blank values
/// and anything else unloadable (e.g. a bare `products/x.webp`) are treated
/// as relative to the storefront root too, except empty -> null.
String? resolveMediaUrl(String? raw, {String base = AppEnv.webBaseUrl}) {
  if (raw == null) return null;
  final String value = raw.trim();
  if (value.isEmpty) return null;
  final String lower = value.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    return value;
  }
  if (value.startsWith('//')) return 'https:$value';
  final String origin = base.endsWith('/')
      ? base.substring(0, base.length - 1)
      : base;
  return value.startsWith('/') ? '$origin$value' : '$origin/$value';
}

/// Pure check behind [AppEnv.assertReleaseConfig], split out so it can be
/// tested without `--dart-define`.
///
/// Only `prod` is checked: dev and staging legitimately point at local hosts.
List<String> prodConfigProblems({
  required String flavor,
  required String apiBaseUrl,
  required String supabaseUrl,
  String webBaseUrl = 'https://optex.co.ke',
  bool webBaseUrlDefined = true,
}) {
  if (flavor != 'prod') return const <String>[];
  final List<String> problems = <String>[];
  if (!webBaseUrlDefined) {
    problems.add(
      'OPTEX_WEB_URL is not set (pass --dart-define=OPTEX_WEB_URL=https://...; '
      'the staging default is for dev builds only)',
    );
  }
  void check(String name, String value) {
    final Uri? uri = Uri.tryParse(value);
    if (uri == null || !uri.hasScheme || uri.host.isEmpty) {
      problems.add('$name is not a valid URL ("$value")');
      return;
    }
    if (uri.scheme != 'https') {
      problems.add('$name must use https ("$value")');
    }
    const Set<String> localHosts = <String>{
      'localhost',
      '127.0.0.1',
      '0.0.0.0',
      '10.0.2.2',
      '10.0.3.2',
    };
    if (localHosts.contains(uri.host) || uri.host.endsWith('.local')) {
      problems.add('$name points at a development host ("${uri.host}")');
    }
  }

  check('API_BASE_URL', apiBaseUrl);
  check('SUPABASE_URL', supabaseUrl);
  check('OPTEX_WEB_URL', webBaseUrl);
  return problems;
}
