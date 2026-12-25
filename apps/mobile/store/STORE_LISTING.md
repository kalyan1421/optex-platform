# OPTEX mobile app — store listing pack

Everything needed to fill in the Google Play Console and App Store Connect listings for
`ke.co.optex.mobile` (same id on both stores). Listing **text** lives in
[`../fastlane/metadata`](../fastlane/metadata) so it can be uploaded with fastlane
(see [`../fastlane/README.md`](../fastlane/README.md)). This file covers the parts that are
forms or creative work, not text files.

Every claim here was checked against the code on 2026-12-07 (`apps/mobile/lib`, the
Info.plist, the AndroidManifest, SPEC-11 and the storefront pages). Nothing in the listing
uses store counts, customer numbers, founding year, ratings or awards. The About page
on the storefront shows figures like these, but nobody has confirmed them, so the listing
leaves them out. Virtual Try-On is not built and is not mentioned.

> **Blocker before a public release.** The owner has decided payments stay in **test
> mode** for now. A build pointed at an API with `PAYMENTS_MODE=mock` marks orders as
> paid when no money has moved. Ship it to **internal testing / TestFlight only**. Don't
> promote it to Play production or submit it for App Store release until live M-Pesa and
> Pesapal credentials are set. If you do, real customers will place "paid" orders that
> nobody paid for, and Apple can reject the build under Guideline 2.1 (incomplete app).

---

## 1. Listing text — character counts

| Store | Field | File | Limit | Used |
|---|---|---|---|---|
| Play | Title | `metadata/android/en-US/title.txt` | 30 | 29 |
| Play | Short description | `metadata/android/en-US/short_description.txt` | 80 | 78 |
| Play | Full description | `metadata/android/en-US/full_description.txt` | 4000 | 2,406 |
| Play | What's new (versionCode 1) | `metadata/android/en-US/changelogs/1.txt` | 500 | 411 |
| Apple | Name | `metadata/en-US/name.txt` | 30 | 29 |
| Apple | Subtitle | `metadata/en-US/subtitle.txt` | 30 | 28 |
| Apple | Keywords | `metadata/en-US/keywords.txt` | 100 bytes | 100 |
| Apple | Promotional text | `metadata/en-US/promotional_text.txt` | 170 | 160 |
| Apple | Description | `metadata/en-US/description.txt` | 4000 | 2,406 |
| Apple | Release notes | `metadata/en-US/release_notes.txt` | 4000 | 411 |
| Apple | Review notes | `metadata/review_information/notes.txt` | 4000 | 2,930 |

Keyword strategy (Apple): name and subtitle already index *optex, opticians, glasses, shop,
eye, tests, frames, m-pesa*. Apple indexes each word once, so the keyword field leaves those
out and adds *eyeglasses, sunglasses, spectacles, optometrist, optical, prescription, lenses,
eyewear, nairobi, kenya, mpesa*. On Play, the title, short description and full description
are all indexed. The full description uses "eyeglasses", "sunglasses", "eye test",
"prescription", "M-Pesa" and "branch" in natural sentences, with no keyword stuffing.

**URLs** in the metadata use the live Vercel storefront, `https://optex-staging.vercel.app`
(the origin on the Supabase auth allow-list). Two things to check before submitting:
1. **Turn off Vercel Deployment Protection for the storefront's production URL**, or move
   to the custom domain. Right now an anonymous visitor gets a Vercel login wall, so both
   stores' reviewers would find the privacy policy and account-deletion pages unreachable,
   and both stores reject a listing for that.
2. When `optexopticians.co.ke` resolves, replace the origin in `support_url.txt`,
   `marketing_url.txt`, `privacy_url.txt`, the last line of both descriptions and
   `review_information/notes.txt`.

**Check before submitting:** the review notes say account deletion is at *Account tab →
Profile → Delete account*. Check that wording against the release build. The in-app
deletion flow (contract C1) was being built in parallel when this was written.

---

## 2. Category — **Shopping** (not Medical)

| | Choice |
|---|---|
| Google Play | **Shopping** |
| App Store primary | **Shopping** (`primary_category.txt`) |
| App Store secondary | **Lifestyle** (`secondary_category.txt`) |

Why not Medical (or Health & Fitness):
- **What the app actually does is retail.** Most screens (catalogue, cart, checkout,
  orders, wishlist) and the SPEC-11 goal (≥35% of online orders placed in-app) are
  commerce. The eye test is a **booking**: the examination happens in a branch, and the
  app doesn't diagnose, measure vision or give treatment advice.
- **Medical brings review scrutiny the app doesn't need.** Apple holds Medical apps to
  Guidelines 1.4.1 and 5.1.3, which can mean regulatory paperwork. Google Play can
  ask Health-category apps for extra health declarations. The app handles health data
  (prescriptions, eye-health form) either way, and that is declared in the privacy forms
  below. The category doesn't change that obligation, but Medical adds friction.
- **Discovery.** People in Kenya who search "glasses", "sunglasses" or "spectacles" are
  shoppers. Shopping is where they browse, and Optex competes with eyewear retailers, not
  telehealth apps.

Lifestyle is the secondary category because fashion eyewear and sunglasses fit there. It
also avoids the Medical review route. If Play Console asks for a **Health apps declaration**
(it asks apps that handle health data), answer it truthfully: the app stores
customer-submitted prescriptions and an eye-health questionnaire for in-branch care, and it
is not a medical device.

---

## 3. Content rating (IARC questionnaire, Google Play) and Apple age rating

Play Console → Policy → App content → Content rating. Category: **"All other app types"**
(not a game, not social/communication).

| Question | Answer | Basis |
|---|---|---|
| Violence, blood, gore | No | Retail catalogue only |
| Sexual content, nudity | No | |
| Profanity / crude humour | No | |
| Controlled substances (drugs, alcohol, tobacco) | No | |
| Gambling, simulated gambling | No | |
| Fear / horror | No | |
| Users can interact or exchange content with each other | **No** | Product pages show only average star ratings and counts. No review text, chat or profiles. |
| Shares the user's location with other users | **No** | Location is used on the device to sort branches and is never sent anywhere |
| Allows purchase of digital goods | **No** | Physical goods only (M-Pesa / Pesapal). No in-app purchases. |
| Unrestricted internet access (open web browser) | **No** | The webview only opens Pesapal's payment page and returns |
| Promotes a commercial product | Yes, its own eyewear (normal for a retail app; doesn't raise the rating) |

**Expected result:** IARC 3+ / PEGI 3 / ESRB Everyone.

**Apple age rating** (App Store Connect → App Information → Age Rating): every content
descriptor is **None**. "Medical or Treatment Information": **None**. The app collects
prescriptions but shows no medical or treatment content. Unrestricted web access: **No**.
Gambling: **No**. Contests: **No**. User-generated content: **No**. Expected rating: **4+**.

---

## 4. Target audience (Play → App content → Target audience and content)

- **Target age group: 18 and over only.** The storefront Terms require customers to be 18,
  or to use the service under a parent's supervision. The app takes payments and collects
  health data.
- "Could the app unintentionally appeal to children?" **No.** There is a *Kids* frames
  category, but it is aimed at the parents who buy the frames. Picking any under-13 age
  band would bring in the Families policy and its SDK restrictions (Firebase Messaging
  would then need review), which the app does not need.
- Ads: **No, the app does not contain ads.** Promo banners on the Home tab advertise
  Optex's own products. They are not third-party ads.
- Government app: No. Financial features declaration: **No** (it takes payments for its
  own goods; it is not a financial service). Health declaration: see §2.

---

## 5. Google Play — Data safety form

Taken from the code: `core/auth`, `features/account` (profile, addresses), `features/clinical`
(prescriptions, eye records, appointments), `features/commerce` (checkout, M-Pesa, Pesapal),
`features/engagement` (FCM push, Remote Config) and the branch locator. **Crashlytics** is
being added; its rows are marked †.

**Overview answers**
- Does the app collect or share any of the required user data types? **Yes**
- Is all user data encrypted in transit? **Yes.** Production builds talk only to
  `https://` endpoints (Render API, Supabase, Firebase, Pesapal). The `http://10.0.2.2`
  defaults in `app_env.dart` are for dev builds only. A prod build must pass
  `--dart-define=API_BASE_URL=https://…`.
- Can users request deletion? **Yes.** There is an in-app *Delete account* option, plus the
  web form at `/account-deletion` (contract C1). Orders, order items and payments are kept,
  without personal details, for tax records. Say so in the deletion URL's page.
- Independent security review: No. Families policy: not applicable.

"Shared" in Play's terms excludes service providers processing on Optex's behalf (Supabase,
Render, Firebase, Africa's Talking, Resend) and transfers the user starts (sending an
M-Pesa prompt to Safaricom, paying on Pesapal). So **nothing is "shared"**.

| Data type (Play category) | Collected | Shared | Optional? | Purposes | Where in code |
|---|---|---|---|---|---|
| **Personal info → Name** | Yes | No | Required | App functionality, Account management | signup, profile, address, appointment and eye-care forms |
| **Personal info → Email address** | Yes | No | Required (sign-in id; Apple "Hide My Email" relay possible) | Account management, App functionality (order emails) | `auth_repository.dart`, profile |
| **Personal info → User IDs** | Yes | No | Required | Account management | Supabase user id / customer id |
| **Personal info → Address** | Yes | No | Optional (not needed for branch pickup) | App functionality (delivery) | `addresses_screen.dart`, checkout |
| **Personal info → Phone number** | Yes | No | Required to transact (delivery contact, M-Pesa prompt, appointment confirmation) | App functionality, Account management | profile, checkout, appointment booking |
| **Personal info → Other info** (age, gender) | Yes | No | Optional | App functionality (clinical intake) | eye-care form (`eye_record.dart`: `age`, `gender`) |
| **Financial info → Purchase history** | Yes | No | Required to transact | App functionality | orders |
| **Financial info → Payment info** | **No** (see note) | — | — | — | — |
| **Health and fitness → Health info** | Yes | No | Optional | App functionality | prescriptions (SPH/CYL/AXIS/ADD/PD), eye-care health-history conditions and notes |
| **Photos and videos → Photos** | Yes | No | Optional | App functionality | prescription photo upload (`scan_picker.dart`, camera or gallery) |
| **App activity → Other user-generated content** | Yes | No | Optional | App functionality | appointment notes, eye-history notes, cancellation reason |
| **App info and performance → Crash logs** † | Yes | No | Required | App functionality (stability), Analytics | Crashlytics |
| **App info and performance → Diagnostics** † | Yes | No | Required | App functionality, Analytics | Crashlytics |
| **Device or other IDs** | Yes | No | Required (Firebase installation id for Remote Config; FCM token only when notifications are allowed) | App functionality (push, version gate) | `push_registrar.dart`, Remote Config |
| **Location → Approximate location** | **No** | — | — | — | Used only on the device to sort branches; never sent (`branch_providers.dart`). Play counts on-device-only processing as not collected. |
| Location → Precise | No | | | | Manifest asks for `ACCESS_COARSE_LOCATION` only |
| Contacts, Messages, Calendar, Audio, Files and docs, Web browsing, Installed apps, Search history | No | | | | Search queries go to the API to return results and are not stored against the user |

Note on **Payment info**: card numbers and the M-Pesa PIN are entered on Pesapal's hosted
page or on the customer's own handset (STK push). They never reach Optex's app code or
servers (Terms page: "we do not store your full card number or M-Pesa PIN"). The M-Pesa
phone number is already declared under Phone number. If the owner prefers the most
cautious declaration, ticking Payment info as *collected, not shared, app functionality*
is also defensible.

**Social sign-in:** if Google or Apple sign-in is enabled (Google is currently disabled
until the OAuth client exists, see SPEC-11 Q2), the data received is name and email. Both
are already declared above.

---

## 6. Apple — App Privacy ("nutrition label")

App Store Connect → App Privacy. **Tracking: No.** There are no ad SDKs, no IDFA, no data
brokers, and `NSUserTrackingUsageDescription` is absent.

**Data linked to the user** (all purposes = *App Functionality* unless noted):

| Apple category → type | Collected | Linked to user | Used for tracking | Purposes |
|---|---|---|---|---|
| Contact Info → Name | Yes | Yes | No | App Functionality |
| Contact Info → Email Address | Yes | Yes | No | App Functionality |
| Contact Info → Phone Number | Yes | Yes | No | App Functionality |
| Contact Info → Physical Address | Yes | Yes | No | App Functionality |
| Health & Fitness → Health | Yes | Yes | No | App Functionality |
| Financial Info → Payment Info | No (entered on Pesapal / the customer's handset; see §5 note) | | | |
| User Content → Photos or Videos | Yes | Yes | No | App Functionality |
| User Content → Other User Content | Yes | Yes | No | App Functionality |
| Identifiers → User ID | Yes | Yes | No | App Functionality |
| Identifiers → Device ID | Yes (FCM token registered against the account) | Yes | No | App Functionality |
| Purchases → Purchase History | Yes | Yes | No | App Functionality |
| Other Data → Other Data Types (age, gender on the eye-care form) | Yes | Yes | No | App Functionality |
| Location → Coarse Location | **No.** Processed on the device only and never sent | | | |

**Data not linked to the user:**

| Apple category → type | Purposes |
|---|---|
| Diagnostics → Crash Data † | App Functionality |
| Diagnostics → Performance Data † (only if Crashlytics performance/ANR data is enabled) | App Functionality |

† If the mobile build calls `FirebaseCrashlytics.setUserIdentifier(...)`, move Crash Data
to *linked to the user*. The recommendation is **not** to set it.

**Privacy manifest:** `ios/Runner` has no `PrivacyInfo.xcprivacy` yet. Each Flutter plugin
ships its own, but the app target should have one too, declaring `NSPrivacyTracking = false`
and the collected data types above (requested from the mobile agent; see the report).

---

## 7. Account deletion

Both stores require it:
- **Apple 5.1.1(v):** an app that lets users create an account must let them **start
  deletion inside the app**. Linking to a website isn't enough unless the link goes straight
  to the deletion flow.
- **Google Play (User Data policy):** you must give a **web URL** where users can ask for
  deletion **without reinstalling the app**, entered at Play Console → App content → Data
  safety → "Delete account URL", plus an in-app path.

What we have and what we enter:
- In-app: Account → Profile → Delete account → `POST /api/me/delete` (contract C1). It is
  refused with a clear message while an order is still open (`OPEN_ORDERS`).
- Web URL for Play: **`https://optex-staging.vercel.app/account-deletion`** (written by the
  web agent). The page must say what gets deleted (profile, addresses, cart, wishlist, device
  tokens, notifications, prescriptions and eye records not tied to an order) and what is
  kept and why (orders, order items and payments, anonymised, for tax records). It must also
  give a way to ask for deletion without the app (sign in on the web, or email the DPO).
- Play also has a separate optional question: "delete some data without deleting the
  account". Answer **Yes**: addresses, wishlist items and the push token (logging out) can
  each be removed on their own.

---

## 8. Screenshot shot list

Capture on a populated demo account (a few orders in different states, one upcoming
appointment, one prescription) against the **test-payments** backend. **Don't show the test
banner in store screenshots.** Shoot the checkout frame before the payment step, or crop it
out. Captions are ≤ 30 characters, one per screen, in brand navy `#2E3192` on white, or
white on navy.

| # | Screen (route) | What must be visible | Caption | Chars |
|---|---|---|---|---|
| 1 | Home (`/`) | Promo banner, category shortcuts, a product rail | Shop frames and sunglasses | 26 |
| 2 | Product page (`/product/:slug`) | Large frame photo, price in KSh, star rating, Add to cart | See every frame up close | 24 |
| 3 | Shop with filter sheet open (`/shop`) | Price, brand, shape, material filters | Filter by shape and price | 25 |
| 4 | Checkout, payment step (`/checkout`) | M-Pesa selected, Pesapal option, server-calculated total | Pay with M-Pesa or Pesapal | 26 |
| 5 | Order tracking (`/orders/:id/tracking`) | Timeline with a dispatched order | Track every order | 17 |
| 6 | Appointment booking (`/appointments/book`) | Date strip and slot grid, "All times are Nairobi time" | Book an eye test in a few taps | 30 |
| 7 | Prescription upload (`/prescriptions/upload`) | Camera / photo choice and a captured prescription | Photograph your prescription | 28 |
| 8 | Branch locator (`/branches`) | Nearest-first list with hours, Call and Directions | Find your nearest branch | 24 |

The first three slots are what most people see in search results, so the order is
deliberate: shop, product, then the M-Pesa reason to install.

**Sizes**

| Store | Device | Pixel size (portrait) | Count |
|---|---|---|---|
| Google Play | Phone | 1080 × 1920 (9:16; any side 320–3840 px, ≥ 1080 px on each side to qualify for promotional placements) | 2 minimum, **8 maximum**, so all 8 above |
| Google Play | 7" / 10" tablet | Optional; skip for v1 | — |
| Apple | iPhone 6.9" | **1320 × 2868** (1290 × 2796 also accepted) | up to 10; use the 8 above |
| Apple | iPhone 6.5" | **1284 × 2778** (1242 × 2688 also accepted). Only needed if 6.9" isn't supplied; App Store Connect scales 6.9" down for smaller iPhones | same 8 |
| Apple | iPad 13" | 2064 × 2752 or 2048 × 2732 | **Required right now**, because the Xcode target has `TARGETED_DEVICE_FAMILY = "1,2"` (iPhone + iPad). Either supply 8 iPad shots or make v1 iPhone-only (recommended; requested from the mobile agent) |

PNG or JPEG, RGB, no alpha, no transparency. Upload paths for fastlane:
`fastlane/metadata/android/en-US/images/phoneScreenshots/1_home.png …` (Play) and
`fastlane/screenshots/en-US/1_home_6.9.png …` (Apple; deliver uses the pixel size to pick the
device class).

Optional app preview video (Apple, 15–30 s, autoplays muted): browse → product → M-Pesa
approve → tracking. It is worth more on iOS than on Play, where `video.txt` stays empty
until there is a YouTube URL.

---

## 9. Feature graphic brief (Google Play, 1024 × 500)

- **Format:** exactly 1024 × 500 px, JPEG or 24-bit PNG, **no alpha**, ≤ 15 MB.
  Path: `fastlane/metadata/android/en-US/images/featureGraphic.png`.
- **Layout:** brand navy `#2E3192` background. Optex logo
  (`apps/mobile/assets/branding/logo.png`) on the left third. Right two-thirds: a real
  product photo of a frame (wait for the owner's photography; don't use stock or AI
  imagery of frames Optex doesn't sell). Accent line in brand red `#E53935`.
- **Text (optional, ≤ 6 words):** "Eyewear, eye tests, M-Pesa." in white Montserrat
  Bold. Play may overlay a play button or crop the edges, so keep all text and the logo
  inside the **central 924 × 400 safe area**.
- **Don't:** use device frames, "best", "#1", "free", "download now", prices, ratings,
  store counts, or anything that suggests Virtual Try-On.

## 10. Icon specs

| Store | Spec | Source |
|---|---|---|
| Google Play listing icon | 512 × 512, 32-bit PNG, ≤ 1 MB, full square (Play applies the mask and shadow) | Export from `assets/branding/icon.png` (1024 × 1024 RGB) at 512 px → `fastlane/metadata/android/en-US/images/icon.png` |
| Android launcher | Adaptive icon: white background, foreground at about 58% coverage | Already set up via `flutter_launcher_icons` (`icon_foreground.png`) |
| App Store icon | 1024 × 1024 PNG, **no alpha**, no rounded corners (Apple applies them) | `assets/branding/icon.png` is 1024 × 1024 RGB with no alpha. Ready. `remove_alpha_ios: true` is set |

**Display name:** the home-screen label is currently `Optex Mobile` (iOS
`CFBundleDisplayName`) and `optex_mobile` (Android `android:label`). Both should read
**`Optex`** or **`OPTEX`** before submission. This is outside this agent's files, so it has
been requested from the mobile agent.

---

## 11. Still needed from the client (checklist)

Accounts and identity
- [ ] **Google Play Console** developer account ($25 one-time), **organisation** type, in
      Optex's legal name. Not Asan's: transferring an app between accounts later is painful (SPEC-11 Q1/Q2)
- [ ] **Apple Developer Program** membership ($99/yr), **organisation** enrolment
- [ ] **D-U-N-S number** for the registered company (free from Dun & Bradstreet; can take
      1–2 weeks). Apple organisation enrolment requires it, and Play organisation accounts
      now ask for one too
- [ ] Registered company name exactly as on the business registration certificate
      (shown as the developer/seller name and copyright holder, `copyright.txt`)
- [ ] Website the stores can verify. A custom domain is best, and Play asks you to verify it

Contact details (shown publicly on the listing)
- [ ] Public **support email** (the storefront shows three different ones today:
      `optexopticals@gmail.com` on Terms, `returns@optexopticians.co.ke`, `dpo@optexopticians.co.ke`, and
      the `.co.ke` domain doesn't resolve, so mail to those addresses may bounce)
- [ ] Public **support phone** (storefront uses `+254 700 897 007`; confirm)
- [ ] **Business / physical address** (Play shows it for apps that sell goods; Contact page
      has "Krishna Park, next to Doctor's Park, 3rd Parklands, Nairobi"; Terms and Privacy
      say "Nairobi CBD", so confirm which one is right)
- [ ] App Review contact (name, phone, email) for App Store Connect

Review and test access
- [ ] A **demo customer account** for reviewers (create it in the production project; enter
      the credentials only in the Play "App access" and Apple "Sign-in information" fields,
      never in the repo)
- [ ] Confirm reviewers may see test-mode payments, or switch to live payments first (see
      the blocker at the top)

Creative
- [ ] Real product photography (the owner said it will come later). Needed for screenshots
      1–2
- [x] Google Play feature graphic and 512 px icon (made 2026-12-24, in
      `fastlane/metadata/android/en-US/images/`; replace the graphic if the client wants
      its own photography)
- [ ] Decide who produces store screenshots (SPEC-11 Q7)

Legal and privacy (details in [`docs/LEGAL-COPY.md`](../../../docs/LEGAL-COPY.md))
- [ ] Privacy policy reachable at a public URL with no login wall
- [ ] Account-deletion page reachable at a public URL
- [ ] Confirm the facts listed in LEGAL-COPY.md (ODPC registration, DPO contact, hosting
      region, warranty and returns terms)
