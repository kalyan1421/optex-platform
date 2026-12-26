import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/storage/secure_store.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// An iPhone keeps the Keychain when an app is deleted; the preferences go.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  tearDown(() => debugDefaultTargetPlatformOverride = null);

  Future<SecureStore> phone(
    TargetPlatform platform, {
    required bool reinstalled,
  }) async {
    debugDefaultTargetPlatformOverride = platform;
    SharedPreferences.setMockInitialValues(<String, Object>{});
    FlutterSecureStorage.setMockInitialValues(<String, String>{});
    final SecureStore store = SecureStore();
    await store.clearAfterReinstall();
    await store.saveSession(accessToken: 'a', refreshToken: 'r');
    if (reinstalled) {
      SharedPreferences.setMockInitialValues(<String, Object>{});
    }
    await store.clearAfterReinstall();
    return store;
  }

  test(
    'deleting the app and installing it again signs an iPhone out',
    () async {
      final SecureStore store = await phone(
        TargetPlatform.iOS,
        reinstalled: true,
      );
      expect(await store.readAccessToken(), isNull);
      expect(await store.readRefreshToken(), isNull);
    },
  );

  test('an ordinary restart keeps the customer signed in', () async {
    final SecureStore store = await phone(
      TargetPlatform.iOS,
      reinstalled: false,
    );
    expect(await store.readAccessToken(), 'a');
  });

  test('so does the first start of this version on Android', () async {
    final SecureStore store = await phone(
      TargetPlatform.android,
      reinstalled: true,
    );
    expect(await store.readRefreshToken(), 'r');
  });
}
