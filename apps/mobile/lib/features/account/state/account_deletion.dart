import 'package:flutter/painting.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../../core/storage/secure_store.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers.dart';
import 'account_providers.dart';

/// What the customer must type to confirm. Upper-case so it cannot be
/// produced by autocorrect finishing an unrelated word.
const String kDeleteConfirmationWord = 'DELETE';

/// True when [typed] is the confirmation word (surrounding spaces ignored,
/// case-sensitive on purpose).
bool isDeleteConfirmation(String typed) =>
    typed.trim() == kDeleteConfirmationWord;

enum AccountDeletionPhase { idle, deleting, blockedByOpenOrders, failed, done }

class AccountDeletionState {
  const AccountDeletionState({
    this.phase = AccountDeletionPhase.idle,
    this.message,
  });

  final AccountDeletionPhase phase;
  final String? message;

  bool get busy => phase == AccountDeletionPhase.deleting;
}

/// Wipes on-device data that is not covered by the session cleanup hooks.
///
/// Preferences hold per-device settings (notification mutes, dismissed
/// prompts); the in-memory image cache can hold prescription thumbnails.
Future<void> clearLocalAppData() async {
  try {
    final SharedPreferences prefs = await SharedPreferences.getInstance();
    await prefs.clear();
    await SecureStore.markInstalled(prefs);
  } catch (_) {
    // A test host without the plugin, or a platform failure: nothing to do.
  }
  PaintingBinding.instance.imageCache
    ..clear()
    ..clearLiveImages();
}

/// Overridable so tests do not touch platform channels.
final Provider<Future<void> Function()> localDataWiperProvider =
    Provider<Future<void> Function()>((Ref ref) => clearLocalAppData);

/// Deletes the signed-in customer's account (contract C1), then signs out
/// and clears everything this device holds for them.
class AccountDeletionController extends Notifier<AccountDeletionState> {
  @override
  AccountDeletionState build() => const AccountDeletionState();

  Future<bool> delete() async {
    if (state.busy) return false;
    state = const AccountDeletionState(phase: AccountDeletionPhase.deleting);
    try {
      await ref.read(accountRepositoryProvider).deleteAccount();
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
      if (e.code == ApiException.openOrders || e.statusCode == 409) {
        state = const AccountDeletionState(
          phase: AccountDeletionPhase.blockedByOpenOrders,
          message:
              'You have an order that is still being paid for, prepared or '
              'delivered. Your account can be deleted once it is completed or '
              'cancelled. Contact us if you need help.',
        );
      } else {
        state = AccountDeletionState(
          phase: AccountDeletionPhase.failed,
          message: e.message,
        );
      }
      return false;
    }

    await ref
        .read(authControllerProvider.notifier)
        .signOutAfterAccountDeletion(
          extraCleanup: ref.read(localDataWiperProvider),
        );
    state = const AccountDeletionState(phase: AccountDeletionPhase.done);
    return true;
  }
}

final NotifierProvider<AccountDeletionController, AccountDeletionState>
accountDeletionProvider =
    NotifierProvider<AccountDeletionController, AccountDeletionState>(
      AccountDeletionController.new,
      // Starts clean each time the page opens, not on last week's error.
      isAutoDispose: true,
    );
