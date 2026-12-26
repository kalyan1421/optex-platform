import 'dart:async';

import 'package:flutter/foundation.dart' show ValueListenable;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show ProviderOrFamily;

import 'auth/auth_models.dart';
import 'auth/auth_repository.dart';
import 'auth/session_manager.dart';
import 'network/api_client.dart';
import 'network/api_exception.dart';
import 'storage/secure_store.dart';

/// The shared object graph. Feature code depends on these, never on
/// constructors, so tests can override any layer.
///
/// Wiring order matters and is enforced by the graph itself:
/// SecureStore -> SessionManager -> ApiClient -> AuthRepository, with the
/// repository's refresh function injected back into the session manager by
/// [bootstrapAuth].
final Provider<SecureStore> secureStoreProvider = Provider<SecureStore>(
  (Ref ref) => SecureStore(),
);

final Provider<SessionManager> sessionManagerProvider =
    Provider<SessionManager>(
      (Ref ref) => SessionManager(ref.watch(secureStoreProvider)),
    );

final Provider<ApiClient> apiClientProvider = Provider<ApiClient>(
  (Ref ref) => ApiClient(tokens: ref.watch(sessionManagerProvider)),
);

/// True while the server is slow to answer (see [ApiClient.slow]).
final Provider<bool> slowServerProvider = Provider<bool>((Ref ref) {
  final ValueListenable<bool> slow = ref.watch(apiClientProvider).slow;
  slow.addListener(ref.invalidateSelf);
  ref.onDispose(() => slow.removeListener(ref.invalidateSelf));
  return slow.value;
});

final Provider<AuthRepository> authRepositoryProvider =
    Provider<AuthRepository>(
      (Ref ref) => AuthRepository(ref.watch(apiClientProvider)),
    );

/// Lets a feature run teardown when the user signs out, without core having to
/// import that feature.
///
/// Cached documents, notification tokens and the like are per-customer, and on
/// a shared handset leaving them behind is a real leak rather than an untidiness.
/// Features register here; [AuthController.logout] runs them.
///
/// These run BEFORE the server session is revoked, while the customer can still
/// authenticate — teardown that has to tell the API something (deregistering this
/// handset from push) cannot do it afterwards. Whether an access token outlives
/// `POST /auth/logout` depends on the auth server's version, so the ordering is
/// the only thing that is safe either way.
class SessionCleanupRegistry {
  SessionCleanupRegistry({this.timeout = const Duration(seconds: 5)});

  /// The longest any single hook may hold up sign-out.
  ///
  /// A hook that talks to the network inherits the API client's timeouts (15s to
  /// connect, 30s to receive), which is far too long to leave someone staring at
  /// a sign-out button. A hook that runs out of time is abandoned — signing out
  /// matters more than tidying up.
  final Duration timeout;

  final List<Future<void> Function()> _callbacks = <Future<void> Function()>[];

  void register(Future<void> Function() callback) => _callbacks.add(callback);

  /// Runs every hook, isolating failures and slowness. One feature's broken or
  /// hanging teardown must not leave the user signed in.
  Future<void> runAll() async {
    for (final Future<void> Function() cb in _callbacks) {
      try {
        await cb().timeout(timeout);
      } catch (_) {
        // Deliberately swallowed — see above. Includes TimeoutException.
      }
    }
  }
}

final Provider<SessionCleanupRegistry> sessionCleanupProvider =
    Provider<SessionCleanupRegistry>((Ref ref) => SessionCleanupRegistry());

/// Where the app is in its sign-in lifecycle.
///
/// [unknown] exists so the router can hold on a splash instead of flashing the
/// login screen while a stored session is being restored.
enum AuthStatus { unknown, authenticated, unauthenticated }

class AuthState {
  const AuthState({required this.status, this.user, this.expired = false});

  final AuthStatus status;
  final AuthUser? user;

  /// Signed out by the server (the session ended), not by the customer.
  final bool expired;

  bool get isAuthenticated => status == AuthStatus.authenticated;
  bool get isResolved => status != AuthStatus.unknown;

  static const AuthState unknown = AuthState(status: AuthStatus.unknown);
  static const AuthState signedOut = AuthState(
    status: AuthStatus.unauthenticated,
  );
  static const AuthState sessionEnded = AuthState(
    status: AuthStatus.unauthenticated,
    expired: true,
  );
}

/// Owns sign-in state for the whole app. The router listens to it.
class AuthController extends Notifier<AuthState> {
  @override
  AuthState build() => AuthState.unknown;

  SessionManager get _session => ref.read(sessionManagerProvider);
  AuthRepository get _repo => ref.read(authRepositoryProvider);

  /// Restores a persisted session at startup, from the phone alone.
  ///
  /// Never waits for the server: the app is not on screen yet, and a sleeping
  /// API held the launch screen for up to 45 seconds. The stored token says who
  /// is signed in; the server is asked afterwards, and only a rejected token
  /// (handled by the interceptor) signs them out. A network failure does not.
  Future<void> restore() async {
    final bool had = await _session.restore();
    if (!had) {
      state = AuthState.signedOut;
      return;
    }
    _signedIn(null);
  }

  /// [user]: who the server just said this is, when it did.
  Future<void> _adopt(AuthSession session, {AuthUser? user}) async {
    await _session.adopt(session);
    _signedIn(user);
  }

  void _signedIn(AuthUser? user) {
    state = AuthState(
      status: AuthStatus.authenticated,
      user: user ?? AuthUser.fromAccessToken(_session.accessToken),
    );
    unawaited(refreshUser());
  }

  Future<AuthResult> login(String email, String password) async {
    final AuthResult result = await _repo.login(
      email: email,
      password: password,
    );
    if (result.session != null) {
      await _adopt(result.session!, user: result.user);
    }
    return result;
  }

  Future<AuthResult> signup(
    String email,
    String password,
    String fullName,
  ) async {
    final AuthResult result = await _repo.signup(
      email: email,
      password: password,
      fullName: fullName,
    );
    if (result.session != null) {
      await _adopt(result.session!, user: result.user);
    }
    return result;
  }

  /// Returns false when the user dismissed the provider sheet — the caller
  /// should do nothing, not show an error.
  Future<bool> signInWithGoogle() async {
    final AuthSession? session = await _repo.signInWithGoogle();
    if (session == null) return false;
    await _adopt(session);
    return true;
  }

  Future<bool> signInWithApple() async {
    final AuthSession? session = await _repo.signInWithApple();
    if (session == null) return false;
    await _adopt(session);
    return true;
  }

  Future<void> logout() async {
    // Teardown first, while the session is still good: deregistering this
    // handset from push is an authenticated call. See [SessionCleanupRegistry].
    await ref.read(sessionCleanupProvider).runAll();
    await _repo.logout();
    await _session.clear();
    state = AuthState.signedOut;
  }

  /// Signs out after the account itself has been deleted server-side.
  ///
  /// Differs from [logout] in one way: there is no server session left to
  /// revoke (the auth user is gone), so `POST /auth/logout` is skipped. The
  /// cleanup hooks still run — they clear the offline cache and push state —
  /// and [extraCleanup] wipes anything else on the device (preferences, image
  /// cache). Every step is best-effort; the session is cleared regardless.
  Future<void> signOutAfterAccountDeletion({
    Future<void> Function()? extraCleanup,
  }) async {
    await ref.read(sessionCleanupProvider).runAll();
    if (extraCleanup != null) {
      try {
        await extraCleanup();
      } catch (_) {
        // Tidying up must never leave a deleted customer signed in.
      }
    }
    await _session.clear();
    state = AuthState.signedOut;
  }

  /// Re-fetches the profile into [AuthState].
  ///
  /// Needed because a name edited on the profile screen otherwise never reaches
  /// the rest of the app — `AuthState.user` would keep serving the value loaded
  /// at sign-in. Deliberately silent on failure: a stale name is a far better
  /// outcome than signing someone out because a refresh call timed out.
  Future<void> refreshUser() async {
    if (!state.isAuthenticated) return;
    final String? asked = _session.accessToken;
    try {
      final AuthUser user = await _repo.me();
      // Signed out, or someone else signed in, while this was on its way.
      final AuthUser? now = state.user;
      if (!ref.mounted || !state.isAuthenticated) return;
      if (now == null ? asked != _session.accessToken : now.id != user.id) {
        return;
      }
      state = AuthState(
        status: AuthStatus.authenticated,
        user: now?.updatedWith(user) ?? user,
      );
    } catch (_) {
      // Keep the existing state.
    }
  }

  /// Requests a password-reset email.
  ///
  /// NOTE: the reset link always points at the **web** app. `resetRedirectUrl`
  /// in `auth-flow.service.ts` builds it from the server-side `WEB_APP_URL` and
  /// deliberately refuses a client-supplied value (an open-redirect guard), so
  /// a mobile user finishes the reset in a browser. Tracked as B-6 in SPEC-11.
  Future<void> requestPasswordReset(String email) =>
      _repo.requestPasswordReset(email);

  /// Called by the interceptor when a refresh is rejected.
  void markSignedOut() {
    // Once: several requests can be refused together.
    if (state.isResolved && !state.isAuthenticated) return;
    state = AuthState.sessionEnded;
  }
}

final NotifierProvider<AuthController, AuthState> authControllerProvider =
    NotifierProvider<AuthController, AuthState>(AuthController.new);

/// The id of the signed-in customer, null while signed out.
final Provider<String?> customerIdProvider = Provider<String?>(
  (Ref ref) => ref.watch(
    authControllerProvider.select(
      (AuthState s) => s.isAuthenticated ? s.user?.id : null,
    ),
  ),
);

/// Everything that loads one customer's own data (see [watchCustomer]), told
/// when the customer changes.
final Provider<Set<ProviderOrFamily>> _personalProvider =
    Provider<Set<ProviderOrFamily>>((Ref ref) {
      final Set<ProviderOrFamily> all = <ProviderOrFamily>{};
      final ProviderContainer container = ref.container;
      final ProviderSubscription<String?> changes = container.listen<String?>(
        customerIdProvider,
        (String? _, String? _) {
          for (final ProviderOrFamily provider in all) {
            container.invalidate(provider, asReload: true);
          }
        },
      );
      ref.onDispose(changes.close);
      return all;
    });

/// Loads [provider] again when the signed-in customer changes, and returns
/// their id. Call it in the `build` of [provider], in place of
/// `ref.watch(customerIdProvider)`, if it loads from the server.
///
/// Watching alone is not enough. A provider hears nothing while its page is
/// hidden, nor once a refresh is waiting to run (tapping the Orders tab asks for
/// one), and that refresh then passed the last customer's data off as current.
String? watchCustomer(Ref ref, ProviderOrFamily provider) {
  ref.read(_personalProvider).add(provider);
  return ref.watch(customerIdProvider);
}

/// Ties a provider to the signed-in customer. Call it first in the `build` of
/// anything that loads one customer's own data.
///
/// The data is loaded again when somebody else signs in, so on a shared phone
/// the next customer never sees the last one's orders or prescriptions. While
/// signed out it is not asked for at all: the page gets a 401, which
/// `AppErrorView` shows with a "Sign in" button.
void loadForCustomer(Ref ref, ProviderOrFamily provider) {
  watchCustomer(ref, provider);
  final AuthState auth = ref.read(authControllerProvider);
  if (auth.isResolved && !auth.isAuthenticated) {
    throw const ApiException(
      message: 'Please sign in to see this.',
      statusCode: 401,
    );
  }
}

/// Reading one customer's own data.
extension OwnValue<T> on AsyncValue<T> {
  /// The value, or null unless the last load worked and is the latest.
  ///
  /// Use this, never `value`, for anything loaded with [loadForCustomer] or
  /// [watchCustomer].
  /// Riverpod keeps the last value through a reload and also on the error that
  /// follows one, so `value` can be the previous customer's: their orders, their
  /// prescriptions. There is no telling those apart from a failed refresh of
  /// this customer's own, so a page shows the error and its "Try again".
  T? get ownValue => isReloading || hasError ? null : value;

  /// The error, unless it is being loaded again for another customer. Riverpod
  /// keeps that too: someone who has just signed in was told to sign in.
  Object? get ownError => isReloading ? null : error;
}

/// Goes up when whatever the last customer left behind must go: pages left open
/// in a tab, half-filled forms. Watch it in the `build` of anything that holds
/// what a customer typed.
///
/// That is on sign-out, and when somebody else signs in. A guest who signs in
/// to finish a booking keeps it, and so does a customer whose session ended and
/// who signs in again.
final NotifierProvider<CustomerChanges, int> customerChangesProvider =
    NotifierProvider<CustomerChanges, int>(CustomerChanges.new);

class CustomerChanges extends Notifier<int> {
  String? _owner;
  int _changes = 0;

  @override
  int build() {
    final AuthState auth = ref.watch(authControllerProvider);
    if (!auth.isResolved || (!auth.isAuthenticated && auth.expired)) {
      return _changes;
    }
    final String? id = auth.isAuthenticated ? auth.user?.id : null;
    if (_owner != null && _owner != id) _changes++;
    _owner = id;
    return _changes;
  }
}

/// Connects the session manager's refresh hook to the repository, closing the
/// loop the graph deliberately left open. Call once at startup.
///
/// Takes the [ProviderContainer] rather than a `Ref` because it runs in `main`,
/// before any widget — and therefore any `Ref` — exists.
Future<void> bootstrapAuth(ProviderContainer container) async {
  final SessionManager session = container.read(sessionManagerProvider);
  final AuthRepository repo = container.read(authRepositoryProvider);

  session.refresher = repo.refresh;
  session.onExpired = () async =>
      container.read(authControllerProvider.notifier).markSignedOut();

  await container.read(secureStoreProvider).clearAfterReinstall();
  await container.read(apiClientProvider).attachClientVersion();
  await container.read(authControllerProvider.notifier).restore();
}
