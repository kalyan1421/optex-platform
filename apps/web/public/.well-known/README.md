# `.well-known/` — App Links and Universal Links

These two files let the Optex mobile app open storefront links
(`/product/<slug>`, `/orders/<id>`, `/appointments`, `/account`, `/profile`)
instead of the browser. JSON cannot carry comments, so the TODOs live here.

They only work on the host the app is built for: the host of
`--dart-define=OPTEX_WEB_URL` (default `https://optex-staging.vercel.app`).
See `apps/mobile/README.md` ("App Links / Universal Links") for the app side.

Note: the Vercel deployments have Deployment Protection on, which puts a login
wall in front of every path, including these files. Android and Apple fetch
them anonymously, so verification fails until the production host is public
(or `/.well-known/*` is excluded from protection).

## `assetlinks.json` (Android)

- `package_name` is `ke.co.optex.mobile` (from `apps/mobile/android/app/build.gradle.kts`).
- **TODO (owner/developer):** replace both `TODO:` entries in
  `sha256_cert_fingerprints` with real fingerprints (colon-separated hex, e.g.
  `AB:CD:...`). Remove any line you do not have yet — a placeholder string is
  harmless but verifies nothing.
  - Play App Signing key: Play Console > the app > Test and release > Setup >
    App signing > "App signing key certificate" SHA-256.
  - Upload key (for sideloaded/internal builds):
    `keytool -list -v -keystore <upload-keystore.jks> -alias <alias>`.
  - Debug builds (optional, for testing on a dev machine):
    `keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android`.
- Check: `adb shell pm verify-app-links --re-verify ke.co.optex.mobile` then
  `adb shell pm get-app-links ke.co.optex.mobile`.

## `apple-app-site-association` (iOS)

- No file extension on purpose; served as `application/json` by the header rule
  in `apps/web/next.config.js`.
- **TODO (owner/developer):** replace `TEAMID` in `appIDs` with the Apple
  Developer Team ID (Membership details in the developer portal). The Xcode
  project currently signs with `DEVELOPMENT_TEAM = AQLMTLP6PD` — use that if it
  is the Optex organisation team.
- Apple caches this file through its CDN; after changing it, reinstall the app
  to re-fetch.
