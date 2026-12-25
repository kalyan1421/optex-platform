# OPTEX mobile app (Flutter, Android + iOS)

The customer app for Optex Opticians: catalogue, cart, checkout (M-Pesa STK /
Pesapal), orders, prescriptions, appointments, push notifications.

- Spec: [`docs/specs/SPEC-11-flutter-mobile-app.md`](../../docs/specs/SPEC-11-flutter-mobile-app.md)
- Code conventions for contributors and AI agents: [`AGENTS.md`](AGENTS.md)
- Store listing copy and fastlane metadata: `store/`, `fastlane/`

Every read and write goes through the OPTEX API (`apps/api`); Supabase is only
used on-device for the Google/Apple sign-in handshake.

## Setup

```bash
cd apps/mobile
flutter pub get
flutter analyze        # must report zero issues
flutter test
```

Flutter 3.47 / Dart 3.13. Android minSdk 24, compile/target SDK 36. iOS is
iPhone-only, portrait-only.

Firebase config files (`android/app/google-services.json`,
`ios/Runner/GoogleService-Info.plist`) are already in the tree for project
`optex-opticians`. Without them push, Remote Config and Crashlytics switch
themselves off; the rest of the app still works.

## Build configuration (`--dart-define`)

| Define | Default | Notes |
| --- | --- | --- |
| `OPTEX_ENV` | `dev` | `dev` \| `staging` \| `prod` |
| `API_BASE_URL` | `http://10.0.2.2:1111/api` | Must end in `/api`. 10.0.2.2 is the host machine from the Android emulator. |
| `SUPABASE_URL` | `http://10.0.2.2:54321` | |
| `SUPABASE_ANON_KEY` | empty | Public anon key. Never the service-role key. Empty disables social sign-in. |
| `OPTEX_WEB_URL` | `https://optex-staging.vercel.app` | Storefront origin: legal pages, account-deletion page, and relative product photos (`/products/<slug>/front.webp`, contract C10). |
| `GOOGLE_SERVER_CLIENT_ID` | empty | Google sign-in. The button is hidden while it is empty. |
| `GOOGLE_IOS_CLIENT_ID` | empty | Google sign-in on iOS. |
| `APPLE_SIGN_IN_ENABLED` | `false` | Shows Sign in with Apple on iOS. Turn on only once the entitlement is wired (see below). |

**Prod guard.** When `OPTEX_ENV=prod`, `AppEnv.assertReleaseConfig()`
(`lib/core/env/app_env.dart`) refuses to start the app if `API_BASE_URL`,
`SUPABASE_URL` or `OPTEX_WEB_URL` is not `https://`, or points at `localhost`,
`127.0.0.1`, `10.0.2.2` or a `.local` host. `scripts/build_release.sh` runs the
same check before it starts a build.

## Running in development

```bash
# Android emulator against the local stack (pnpm dev:api + docker compose)
flutter run --dart-define=OPTEX_ENV=dev

# A physical device or the hosted API
flutter run \
  --dart-define=OPTEX_ENV=staging \
  --dart-define=API_BASE_URL=https://optex-api.optexwork.workers.dev/api \
  --dart-define=SUPABASE_URL=https://<project-ref>.supabase.co \
  --dart-define=SUPABASE_ANON_KEY=<anon key>
```

Payments are in test mode. With the API's `PAYMENTS_MODE=mock`, an M-Pesa
number ending `000` fails, one ending `111` never confirms (shows the timeout
screen), and any other number succeeds after about 8 seconds.

## Layout rules

- **Boxes that hold text:** size them with `textBoxHeight` / `textGrowth` from
  `ui_kit/text_growth.dart`, never `textScaler.scale(<height>)`. Since Android
  14 the system enlarges small text by half and large sizes hardly at all, so
  such a box stays the same height while its text outgrows it.
- **Bottom sheets and long lists:** leave room for the phone's own buttons with
  `sheetBottomInset(context)` or `MediaQuery.paddingOf(context).bottom`.
  `useSafeArea: true` on a sheet does not cover the bottom.
- **Two buttons side by side:** `ButtonPair`, which stacks them when they do not
  fit. **Titles that must stay whole** (order numbers): `FitTitle`.
- `test/large_text_layout_test.dart` checks this at 320, 360 and 407 points
  wide with Android's real 150% text sizes. Add a screen there when you build
  one with fixed-height cards.

## Release builds

Use the script. It validates the configuration and then builds with
obfuscation and split debug info:

```bash
export SUPABASE_URL=https://<project-ref>.supabase.co
export SUPABASE_ANON_KEY=<anon key>
export OPTEX_WEB_URL=https://<storefront origin>
# optional: API_BASE_URL (defaults to https://optex-api.optexwork.workers.dev/api),
#           GOOGLE_SERVER_CLIENT_ID, GOOGLE_IOS_CLIENT_ID, APPLE_SIGN_IN_ENABLED,
#           BUILD_NAME, BUILD_NUMBER

scripts/build_release.sh appbundle   # -> build/app/outputs/bundle/release/app-release.aab
scripts/build_release.sh apk         # -> build/app/outputs/flutter-apk/app-release.apk (install directly, for testers)
scripts/build_release.sh ipa         # -> build/ios/ipa/  (needs an Apple team, see below)
TARGET_PLATFORM=android-arm64 scripts/build_release.sh apk   # one modern phone: 56 MB instead of 97
```

Equivalent raw commands:

```bash
flutter build appbundle --release \
  --dart-define=OPTEX_ENV=prod \
  --dart-define=API_BASE_URL=https://optex-api.optexwork.workers.dev/api \
  --dart-define=SUPABASE_URL=https://<project-ref>.supabase.co \
  --dart-define=SUPABASE_ANON_KEY=<anon key> \
  --dart-define=OPTEX_WEB_URL=https://<storefront origin> \
  --obfuscate --split-debug-info=build/symbols/appbundle

flutter build ipa --release \
  --dart-define=OPTEX_ENV=prod \
  --dart-define=API_BASE_URL=https://optex-api.optexwork.workers.dev/api \
  --dart-define=SUPABASE_URL=https://<project-ref>.supabase.co \
  --dart-define=SUPABASE_ANON_KEY=<anon key> \
  --dart-define=OPTEX_WEB_URL=https://<storefront origin> \
  --obfuscate --split-debug-info=build/symbols/ipa
```

Bump `version:` in `pubspec.yaml` (or pass `BUILD_NAME`/`BUILD_NUMBER`) for
every store upload; the build number must always increase.

### Android signing

Release builds read `android/key.properties` if it exists. It is git-ignored;
never commit it or the keystore.

```properties
# android/key.properties
storeFile=/absolute/path/to/optex-upload.jks
storePassword=...
keyAlias=upload
keyPassword=...
```

Create the upload key once:

```bash
keytool -genkey -v -keystore ~/optex-upload.jks -keyalg RSA -keysize 2048 \
  -validity 10000 -alias upload
```

Without `key.properties` the release build is signed with the **debug** key
and Gradle prints a loud warning. That is fine for `flutter run --release`, but
Play rejects such a bundle. Enrol in Play App Signing and register the upload
key's SHA-1 in Firebase (and, for Google sign-in, in Google Cloud).

Release builds run R8 (`isMinifyEnabled` + `isShrinkResources`); keep rules
for Firebase, Crashlytics, webview_flutter and flutter_local_notifications are
in `android/app/proguard-rules.pro`.

### iOS entitlements

`ios/Runner/Runner.entitlements` holds `aps-environment` (push),
`com.apple.developer.applesignin` and `com.apple.developer.associated-domains`
(Universal Links). It **is wired into the build**: `CODE_SIGN_ENTITLEMENTS =
Runner/Runner.entitlements` is set on the Runner target in all three
configurations. Simulator builds are unaffected; device and archive builds need
the Apple Developer team to have Push Notifications, Sign in with Apple and
Associated Domains enabled on the `ke.co.optex.mobile` App ID (automatic
signing adds them when the team allows it). If a device build has to be made
before that, delete the line from the three Runner configurations in
`ios/Runner.xcodeproj/project.pbxproj` (Xcode: Runner target > Build Settings >
Code Signing Entitlements).

Then build with `--dart-define=APPLE_SIGN_IN_ENABLED=true` to show the Apple
button, upload the APNs auth key to Firebase (Project settings > Cloud
Messaging), and confirm `DEVELOPMENT_TEAM`.

### App Links / Universal Links

Storefront URLs open the app when it is installed. Claimed paths:
`/product/<slug>`, `/orders`, `/orders/<id>[/tracking|/receipt]`,
`/order-confirmation/<id>`, `/appointments`, `/account`, `/profile`. Checkout and
payment-return URLs are deliberately not claimed. Web paths are translated to
app routes in `lib/core/router/web_links.dart` (`/profile` -> `/account`,
`/order-confirmation/<id>` -> `/orders/<id>`, ...).

The host is the host of `--dart-define=OPTEX_WEB_URL` (default
`https://optex-staging.vercel.app`). To change it:

1. Build with `--dart-define=OPTEX_WEB_URL=https://<host>`. Android picks the
   host up from that define automatically (`android/app/build.gradle.kts`
   decodes Flutter's dart-defines into the `optexWebHost` manifest placeholder;
   `-PoptexWebHost=<host>` overrides it).
2. iOS: set `OPTEX_WEB_HOST = <host>` in `ios/Flutter/Debug.xcconfig` and
   `ios/Flutter/Release.xcconfig` (the entitlement reads
   `applinks:$(OPTEX_WEB_HOST)`; xcconfig cannot decode dart-defines).
3. Serve `apps/web/public/.well-known/assetlinks.json` (fill in the SHA-256
   signing fingerprints) and `apple-app-site-association` (fill in the Team ID)
   from that host — see `apps/web/public/.well-known/README.md`. Vercel
   Deployment Protection must not cover `/.well-known/*`.

Test: `adb shell am start -a android.intent.action.VIEW -d
"https://<host>/product/<slug>"`, or `xcrun simctl openurl booted
"https://<host>/orders/<id>"`. The `optex://` scheme still works as before.

Push taps use the same routes: the FCM `data` block may carry `route` (an
in-app path), `link`, or `type` + `id` (`order`, `appointment`, `product` with
the slug as id, `prescription`, `offer`); anything unresolvable opens the
notification centre. See `lib/features/engagement/domain/push_payload.dart`.

The app-level privacy manifest is `ios/Runner/PrivacyInfo.xcprivacy`. Keep it in
step with the App Store "App Privacy" answers.

## Crash reporting

Firebase Crashlytics is initialised in `lib/core/crash/crash_reporting.dart`
(`FlutterError.onError` + `PlatformDispatcher.onError`). Collection is off in
debug builds. If Firebase is not configured it does nothing.

- **Android:** the Crashlytics Gradle plugin uploads the R8 mapping file during
  release builds automatically.
- **Obfuscated Dart symbols** (both platforms): after a release build, upload
  the split debug info so Dart stack traces are readable:

  ```bash
  firebase crashlytics:symbols:upload --app=<FIREBASE_APP_ID> build/symbols/appbundle
  firebase crashlytics:symbols:upload --app=<FIREBASE_APP_ID> build/symbols/ipa
  ```

- **iOS dSYMs:** add a Run Script build phase to the Runner target, after
  "Embed Frameworks" (Xcode > Runner target > Build Phases > + > New Run Script
  Phase):

  ```bash
  "${BUILD_DIR%/Build/*}/SourcePackages/checkouts/firebase-ios-sdk/Crashlytics/run"
  ```

  with input files
  `${DWARF_DSYM_FOLDER_PATH}/${DWARF_DSYM_FILE_NAME}` and
  `${DWARF_DSYM_FOLDER_PATH}/${DWARF_DSYM_FILE_NAME}/Contents/Resources/DWARF/${PRODUCT_NAME}`,
  and set Debug Information Format to "DWARF with dSYM File" for Release. Or,
  for an archive already built, upload by hand:

  ```bash
  <path to firebase-ios-sdk>/Crashlytics/upload-symbols \
    -gsp ios/Runner/GoogleService-Info.plist -p ios build/ios/archive/Runner.xcarchive/dSYMs
  ```

## Branding assets

- App icons: `assets/branding/icon.png` + `icon_foreground.png`, regenerate with
  `dart run flutter_launcher_icons`.
- Native splash (brand blue `#2E3192`, logo on a white disc):
  `assets/branding/splash/`, configured under `flutter_native_splash:` in
  `pubspec.yaml`; regenerate with `dart run flutter_native_splash:create`.
- Notification small icon: `android/app/src/main/res/drawable/ic_stat_optex.xml`
  (monochrome). FCM defaults (icon, colour, `optex_updates` channel) are set in
  `AndroidManifest.xml`.

## Blocked on store accounts

These need the Play Console and Apple Developer accounts, which do not exist
yet:

- Android upload key + Play App Signing, then the upload-key SHA-1 in Firebase
  and Google Cloud (Google sign-in in release builds).
- Google OAuth consent screen and client IDs (`GOOGLE_SERVER_CLIENT_ID`,
  `GOOGLE_IOS_CLIENT_ID`), plus the Supabase Google provider.
- Apple team: signing (capabilities for the entitlements above), APNs key in
  Firebase, Sign in with Apple service + Supabase Apple provider, and the Team ID
  in `apple-app-site-association`.
- Android App Links: the Play App Signing / upload key SHA-256 in
  `apps/web/public/.well-known/assetlinks.json`.
- Store listings, screenshots and review submission (`store/`, `fastlane/`).

## Where things live (for store review notes)

- Delete account: **Account → Profile → Delete account** (typed `DELETE` confirmation, calls `POST /api/me/delete`). The web page `/account-deletion` is linked from Account → Help & legal.
- Payment test mode: when `GET /api/payments/config` returns a mode other than `live`, checkout and the order confirmation show a "Test payments — no real money is charged" strip. In `mock` mode the M-Pesa waiting state offers "Simulate success / failure", and Pesapal shows a native test dialog instead of the webview.
- Cash on delivery is offered first when the server lists `cod` in `methods`.
