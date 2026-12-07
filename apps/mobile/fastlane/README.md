# fastlane: store listing metadata

This folder holds the **listing text** for Google Play and the App Store in the layout
fastlane `supply` (Play) and `deliver` (App Store) expect. Forms, screenshots and the
client checklist are in [`../store/STORE_LISTING.md`](../store/STORE_LISTING.md).

```
metadata/
  android/en-US/            # supply (Google Play)
    title.txt  short_description.txt  full_description.txt  video.txt
    changelogs/<versionCode>.txt        # 1.txt = pubspec version 1.0.0+1
    images/                             # add: icon.png, featureGraphic.png, phoneScreenshots/
  en-US/                    # deliver (App Store)
    name.txt subtitle.txt description.txt keywords.txt promotional_text.txt
    release_notes.txt support_url.txt marketing_url.txt privacy_url.txt
  review_information/notes.txt          # App Review notes (no credentials)
  primary_category.txt  secondary_category.txt
```

No credentials live here. Demo-account details go into Play Console → App content → App
access and App Store Connect → App Review → Sign-in information, or into
`review_information/demo_user.txt` / `demo_password.txt` **only on the machine that
uploads**. Never commit those two files.

## Prerequisites (not done yet; they depend on the client's store accounts)

- `gem install fastlane` (or a `Gemfile` with `gem "fastlane"` and `bundle exec`)
- Play: the app must already exist in Play Console, and the **first AAB must be uploaded by
  hand**, because Play doesn't accept API uploads for a brand-new app. You also need a Google
  Cloud service-account JSON with access to the app in Play Console → Users and permissions.
  Keep it outside the repo.
- Apple: the app record (`ke.co.optex.mobile`) must exist in App Store Connect, plus an
  App Store Connect API key (`.p8`, key id, issuer id). Keep it outside the repo.

## Upload metadata only (no binary, no screenshots)

Run from `apps/mobile`:

```bash
# Google Play — listing text + changelog, nothing else
fastlane supply \
  --package_name ke.co.optex.mobile \
  --json_key /path/outside/repo/play-service-account.json \
  --metadata_path fastlane/metadata/android \
  --skip_upload_apk true --skip_upload_aab true \
  --skip_upload_images true --skip_upload_screenshots true \
  --track internal

# App Store — listing text, URLs, categories and review notes, nothing else
fastlane deliver \
  --app_identifier ke.co.optex.mobile \
  --api_key_path /path/outside/repo/asc_api_key.json \
  --metadata_path fastlane/metadata \
  --skip_binary_upload true --skip_screenshots true \
  --ignore_language_directory_validation true \
  --submit_for_review false --force true
```

`--ignore_language_directory_validation` is there because `deliver` scans `metadata/` and
would otherwise reject the `android/` folder as an unknown locale.

Check before anything is uploaded: `fastlane deliver --verify_only true …` runs the
same validation without changing App Store Connect. On Play, upload to the `internal` track
first.

## Adding images later

- Play: `metadata/android/en-US/images/icon.png` (512 × 512), `featureGraphic.png`
  (1024 × 500), `phoneScreenshots/1_home.png … 8_branches.png`. Then drop
  `--skip_upload_images` / `--skip_upload_screenshots`.
- Apple: `fastlane/screenshots/en-US/*.png` at 1320 × 2868 (6.9"). Then drop
  `--skip_screenshots` and add `--screenshots_path fastlane/screenshots`.

## Each release

1. Bump `version:` in `pubspec.yaml` (`1.0.1+2` means build number 2).
2. Add `metadata/android/en-US/changelogs/2.txt` (≤ 500 chars) and update
   `metadata/en-US/release_notes.txt`.
3. Re-run the two commands above, after the binaries are uploaded.

A `Fastfile` isn't included on purpose. The commands above are the whole workflow until
signing and CI upload are set up, and those depend on the store accounts.
