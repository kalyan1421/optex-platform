import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/auth/auth_repository.dart';
import 'package:optex_mobile/core/auth/session_manager.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/features/account/data/account_repository.dart';
import 'package:optex_mobile/features/account/state/account_deletion.dart';
import 'package:optex_mobile/features/account/state/account_providers.dart';
import 'package:optex_mobile/features/account/ui/delete_account_screen.dart';

/// Account deletion (contract C1): POST /me/delete, then a local sign-out that
/// skips the server logout and wipes the device; a 409 OPEN_ORDERS keeps the
/// customer signed in with an explanation.
class _FakeAccountRepo extends Fake implements AccountRepository {
  _FakeAccountRepo(this.log, {this.error});
  final List<String> log;
  final ApiException? error;

  @override
  Future<void> deleteAccount() async {
    log.add('api-delete');
    if (error != null) throw error!;
  }
}

class _FakeAuthRepo extends Fake implements AuthRepository {
  _FakeAuthRepo(this.log);
  final List<String> log;

  @override
  Future<void> logout() async => log.add('server-logout');
}

class _FakeSession extends Fake implements SessionManager {
  _FakeSession(this.log);
  final List<String> log;

  @override
  Future<void> clear() async => log.add('session-clear');
}

ProviderContainer _container(List<String> log, {ApiException? error}) {
  final ProviderContainer c = ProviderContainer(
    overrides: [
      accountRepositoryProvider.overrideWithValue(
        _FakeAccountRepo(log, error: error),
      ),
      authRepositoryProvider.overrideWithValue(_FakeAuthRepo(log)),
      sessionManagerProvider.overrideWithValue(_FakeSession(log)),
      localDataWiperProvider.overrideWithValue(() async => log.add('wipe')),
    ],
  );
  c.read(sessionCleanupProvider).register(() async => log.add('hooks'));
  return c;
}

void main() {
  group('confirmation word', () {
    test('only the exact word confirms', () {
      expect(isDeleteConfirmation('DELETE'), isTrue);
      expect(isDeleteConfirmation('  DELETE '), isTrue);
      expect(isDeleteConfirmation('delete'), isFalse);
      expect(isDeleteConfirmation('DELET'), isFalse);
      expect(isDeleteConfirmation(''), isFalse);
    });
  });

  group('AccountDeletionController', () {
    test('success deletes, runs hooks, wipes, clears session — no server '
        'logout', () async {
      final List<String> log = <String>[];
      final ProviderContainer c = _container(log);
      addTearDown(c.dispose);

      final bool ok = await c.read(accountDeletionProvider.notifier).delete();

      expect(ok, isTrue);
      expect(log, <String>['api-delete', 'hooks', 'wipe', 'session-clear']);
      expect(c.read(authControllerProvider).status, AuthStatus.unauthenticated);
      expect(c.read(accountDeletionProvider).phase, AccountDeletionPhase.done);
    });

    test('409 OPEN_ORDERS blocks and keeps the customer signed in', () async {
      final List<String> log = <String>[];
      final ProviderContainer c = _container(
        log,
        error: const ApiException(
          message: 'Open orders',
          statusCode: 409,
          code: ApiException.openOrders,
        ),
      );
      addTearDown(c.dispose);

      final bool ok = await c.read(accountDeletionProvider.notifier).delete();

      expect(ok, isFalse);
      expect(log, <String>['api-delete']);
      final AccountDeletionState s = c.read(accountDeletionProvider);
      expect(s.phase, AccountDeletionPhase.blockedByOpenOrders);
      expect(s.message, contains('still being paid for'));
    });

    test('other failures surface the server message', () async {
      final List<String> log = <String>[];
      final ProviderContainer c = _container(
        log,
        error: const ApiException(message: 'Server down', statusCode: 503),
      );
      addTearDown(c.dispose);

      await c.read(accountDeletionProvider.notifier).delete();

      final AccountDeletionState s = c.read(accountDeletionProvider);
      expect(s.phase, AccountDeletionPhase.failed);
      expect(s.message, 'Server down');
      expect(log, isNot(contains('session-clear')));
    });
  });

  testWidgets('delete button stays disabled until DELETE is typed', (
    WidgetTester tester,
  ) async {
    final List<String> log = <String>[];
    final ProviderContainer c = _container(
      log,
      error: const ApiException(
        message: 'x',
        statusCode: 409,
        code: ApiException.openOrders,
      ),
    );
    addTearDown(c.dispose);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: c,
        child: const MaterialApp(home: DeleteAccountScreen()),
      ),
    );

    FilledButton button() => tester.widget<FilledButton>(
      find.descendant(
        of: find.byKey(const Key('delete-account-submit')),
        matching: find.byType(FilledButton),
      ),
    );
    expect(button().onPressed, isNull);

    await tester.enterText(
      find.byKey(const Key('delete-account-confirm')),
      'delete',
    );
    await tester.pump();
    expect(button().onPressed, isNull);

    await tester.enterText(
      find.byKey(const Key('delete-account-confirm')),
      'DELETE',
    );
    await tester.pump();
    expect(button().onPressed, isNotNull);

    await tester.ensureVisible(find.byKey(const Key('delete-account-submit')));
    await tester.tap(find.byKey(const Key('delete-account-submit')));
    await tester.pumpAndSettle();

    expect(log, <String>['api-delete']);
    expect(find.byKey(const Key('delete-account-error')), findsOneWidget);
    expect(find.text('View my orders'), findsOneWidget);
  });
}
