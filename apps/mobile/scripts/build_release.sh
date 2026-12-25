#!/usr/bin/env bash
# Builds a production OPTEX release: an Android App Bundle (Play), an APK
# (installed directly on a phone) or an iOS IPA.
#
#   scripts/build_release.sh appbundle
#   scripts/build_release.sh apk
#   scripts/build_release.sh ipa
#
# Configuration comes from the environment (never hard-code keys here):
#   API_BASE_URL       default https://optex-api.optexwork.workers.dev/api, the
#                      fixed address in front of the API (docs/CLOUDFLARE.md)
#   SUPABASE_URL       required, https://<ref>.supabase.co
#   SUPABASE_ANON_KEY  required (public anon key — not the service-role key)
#   OPTEX_WEB_URL      required, public storefront origin, no trailing slash.
#                      There is deliberately no default: the app's built-in
#                      fallback is the STAGING storefront, and a prod build
#                      without the define now refuses to start.
#   GOOGLE_SERVER_CLIENT_ID, GOOGLE_IOS_CLIENT_ID, APPLE_SIGN_IN_ENABLED  optional
#   BUILD_NAME / BUILD_NUMBER  optional overrides of pubspec's version
#   TARGET_PLATFORM    optional, e.g. android-arm64: an APK for one modern
#                      phone, much smaller and quicker to copy than all three
#
# The same rules are enforced again at app startup by AppEnv.assertReleaseConfig()
# (lib/core/env/app_env.dart); this script fails before spending a build on them.
set -euo pipefail

cd "$(dirname "$0")/.."

TARGET="${1:-}"
case "$TARGET" in
  appbundle|apk|ipa) ;;
  *) echo "usage: $0 appbundle|apk|ipa" >&2; exit 64 ;;
esac

API_BASE_URL="${API_BASE_URL:-https://optex-api.optexwork.workers.dev/api}"
SUPABASE_URL="${SUPABASE_URL:-}"
SUPABASE_ANON_KEY="${SUPABASE_ANON_KEY:-}"
OPTEX_WEB_URL="${OPTEX_WEB_URL:-}"

fail=0
check_url() {
  local name="$1" value="$2"
  if [[ -z "$value" ]]; then
    echo "ERROR: $name is not set" >&2; fail=1; return
  fi
  if [[ "$value" != https://* ]]; then
    echo "ERROR: $name must use https:// (got $value)" >&2; fail=1
  fi
  local host="${value#*://}"; host="${host%%/*}"; host="${host%%:*}"
  case "$host" in
    localhost|127.0.0.1|0.0.0.0|10.0.2.2|10.0.3.2|*.local)
      echo "ERROR: $name points at a development host ($host)" >&2; fail=1 ;;
  esac
}
check_url API_BASE_URL "$API_BASE_URL"
check_url SUPABASE_URL "$SUPABASE_URL"
check_url OPTEX_WEB_URL "$OPTEX_WEB_URL"
if [[ "$OPTEX_WEB_URL" == */ ]]; then
  echo "ERROR: OPTEX_WEB_URL must not end with a slash (got $OPTEX_WEB_URL)" >&2; fail=1
fi
if [[ -z "$SUPABASE_ANON_KEY" ]]; then
  echo "ERROR: SUPABASE_ANON_KEY is not set" >&2; fail=1
fi
[[ "$fail" -eq 0 ]] || exit 1

if [[ "$TARGET" == "appbundle" && ! -f android/key.properties ]]; then
  echo "WARNING: android/key.properties missing — the bundle will be DEBUG-signed and Play will reject it." >&2
fi
if [[ "$TARGET" == "apk" && ! -f android/key.properties ]]; then
  echo "WARNING: android/key.properties missing — the APK will be DEBUG-signed: for testing only. Testers must uninstall it before installing a properly signed build." >&2
fi

DEFINES=(
  --dart-define=OPTEX_ENV=prod
  --dart-define=API_BASE_URL="$API_BASE_URL"
  --dart-define=SUPABASE_URL="$SUPABASE_URL"
  --dart-define=SUPABASE_ANON_KEY="$SUPABASE_ANON_KEY"
  --dart-define=OPTEX_WEB_URL="$OPTEX_WEB_URL"
)
[[ -n "${GOOGLE_SERVER_CLIENT_ID:-}" ]] && DEFINES+=(--dart-define=GOOGLE_SERVER_CLIENT_ID="$GOOGLE_SERVER_CLIENT_ID")
[[ -n "${GOOGLE_IOS_CLIENT_ID:-}" ]] && DEFINES+=(--dart-define=GOOGLE_IOS_CLIENT_ID="$GOOGLE_IOS_CLIENT_ID")
[[ -n "${APPLE_SIGN_IN_ENABLED:-}" ]] && DEFINES+=(--dart-define=APPLE_SIGN_IN_ENABLED="$APPLE_SIGN_IN_ENABLED")

VERSION_ARGS=()
[[ -n "${BUILD_NAME:-}" ]] && VERSION_ARGS+=(--build-name="$BUILD_NAME")
[[ -n "${BUILD_NUMBER:-}" ]] && VERSION_ARGS+=(--build-number="$BUILD_NUMBER")

[[ -n "${TARGET_PLATFORM:-}" ]] && VERSION_ARGS+=(--target-platform="$TARGET_PLATFORM")

# Obfuscated Dart; the symbol files are what make Crashlytics traces readable.
# Upload them afterwards — see README ("Crash reporting").
SYMBOLS_DIR="build/symbols/$TARGET"

set -x
flutter build "$TARGET" --release \
  "${DEFINES[@]}" \
  ${VERSION_ARGS[@]+"${VERSION_ARGS[@]}"} \
  --obfuscate --split-debug-info="$SYMBOLS_DIR"
