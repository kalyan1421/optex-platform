# Build log — Optex mobile refresh

Screen IDs come from [recon.md](recon.md). Built 2026-12-09 on the local
branch `feature/mobile-ui-refresh`. Five agents built in parallel, then an
integration pass. Every screen below was opened in the iOS simulator
(iPhone 17 Pro) against the local API, unless the note says otherwise.

Clean room: no code, images, icons, illustrations or copy came from the
reference. Icons are Phosphor (MIT). Empty-state illustrations are drawn in
code.

| ID                     | Status       | What is missing                                                                                                                                          | Harder than expected                                                                                                                                                       |
| ---------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S01 Launch             | done         | —                                                                                                                                                        | —                                                                                                                                                                          |
| S02 Home               | done         | No proximity strip with distance (the app does not ask for location on Home). No promo/campaign carousels, because there is no CMS content for them yet. | Category tiles need images; the API has none, so a tile without one falls back to a drawn frame.                                                                           |
| S03 Category sheet     | done         | —                                                                                                                                                        | —                                                                                                                                                                          |
| S04 Search             | done         | —                                                                                                                                                        | Recent searches are kept on the device (8, newest first, Clear). A term counts when submitted, filled in, or still in the box on leaving, not every half-typed word.       |
| S05 Product list       | done         | No Classic / Premium / On sale segment: the catalogue has no such tiers.                                                                                 | —                                                                                                                                                                          |
| S05a/b Product cards   | done         | —                                                                                                                                                        | —                                                                                                                                                                          |
| S06 Filters            | done         | Facet counts are not shown: the API has no facets endpoint.                                                                                              | —                                                                                                                                                                          |
| S07 Sort sheet         | done         | —                                                                                                                                                        | —                                                                                                                                                                          |
| S08 View sheet         | done         | Two modes (list, grid), not three.                                                                                                                       | —                                                                                                                                                                          |
| S09 Product page       | done         | No 360° or video media, no inspiration grid.                                                                                                             | —                                                                                                                                                                          |
| S10–S12 Lens flow      | done         | —                                                                                                                                                        | Lens prices must come from the server (`place_order` prices them), so the flow only shows what the API returns.                                                            |
| S13 Enter power        | done         | —                                                                                                                                                        | —                                                                                                                                                                          |
| S13a Saved powers      | done         | —                                                                                                                                                        | —                                                                                                                                                                          |
| S14 Leave-flow sheet   | done         | —                                                                                                                                                        | —                                                                                                                                                                          |
| S15 Bag                | done         | —                                                                                                                                                        | —                                                                                                                                                                          |
| S15a Coupon dialog     | done         | Only appears when `PROMO_CODES_ENABLED` is on (off by default).                                                                                          | —                                                                                                                                                                          |
| S15b Delivery / pickup | done         | —                                                                                                                                                        | Pickup needed API work: `pickupBranchId` at checkout, and tracking labels "On its way" / "Collected" for pickup orders.                                                    |
| S15c Remove item sheet | done         | —                                                                                                                                                        | —                                                                                                                                                                          |
| S16 Try-on             | done         | Live camera not testable in the simulator; photo mode and controls checked.                                                                              | —                                                                                                                                                                          |
| S17 Branches tab       | done         | No branch photos or ratings (no data).                                                                                                                   | The 13:00–14:00 break is an appointment-slot setting, not shop hours, so "Open now" does not show the branch as closed at lunch. Closures (public holidays) are respected. |
| S18 Eye test tab       | done         | —                                                                                                                                                        | The reference advertises a free eye test. Optex fees are not confirmed (seeded at KES 0), so no screen says "free".                                                        |
| S19 Orders tab         | done         | No "purchased for" profile picker (one profile per account).                                                                                             | —                                                                                                                                                                          |
| S20 Order detail       | done         | —                                                                                                                                                        | —                                                                                                                                                                          |
| S21 Account            | done         | —                                                                                                                                                        | Opening a tab screen from Account (which sits over the tab bar) crashed go_router. Fixed with `openRoute` (see `lib/features/support/open_route.dart`).                    |
| S22 Prescriptions      | done         | —                                                                                                                                                        | —                                                                                                                                                                          |
| S23 Policies           | done         | Opens the storefront page in an in-app browser tab, on purpose: the legal text has one source, editable without an app release.                          | —                                                                                                                                                                          |
| S24 Membership         | out of scope | Optex has no membership.                                                                                                                                 | —                                                                                                                                                                          |

## Checked in the simulator on 2026-12-09

Home, search (brand query), All frames list with a chip filter, the filter
sheet, compare (empty), product page, try-on (photo picker, See details),
wishlist (add and remove a test item), bag, Account, My prescriptions,
notifications (tapping one opens its order's progress), Orders list, order
detail for a pickup order, Branches (28 branches), Eye test, and booking steps
1–4 (branch, type, day, time; lunch break skipped). Step 5 was not submitted,
so no booking was made.

## Gates on 2026-12-09

- `flutter analyze`: no issues. `flutter test`: 411 pass.
- API typecheck and admin typecheck: clean. API unit tests: 780 pass.
- API e2e `orders`, `delivery-zones`, `order-status-history`,
  `order-source`, `prescriptions`: 85 pass.

## Home banners, layout and icons (2026-12-10)

- **Hero.** Full-width carousel, auto-advancing every 5 s, pausing on touch.
  Uploaded banners (admin → Promotions) replace the drawn ones. Drawn ones
  use real frame cut-outs and live counts: frames, try-on, eye test, kids
  (kids only with a kids category and a kids cut-out).
- **Below it.** Promo strip (delivery terms, branch pickup, power later),
  four-to-a-row tinted category tiles (a try-on tile fills a gap in the last
  row), product rows, "Shop by shape" grid (shapes with a cut-out, even
  count), a dark try-on card, and an eye test / branch pair.
- **Icons.** Every screen moved to the thin Phosphor Light weight.
- **Harder than expected.** The delivery figure showed in both the hero and
  the strip, so the hero dropped it. Cut-out drop shadows read as a stray dot
  under each frame, so they were removed.
- **Missing.** Sunglasses has no cut-out, so its tile shows a glyph. No
  men/women split (the catalogue is mostly unisex). No uploaded banners yet.

## Gates on 2026-12-10

- `flutter analyze`: no issues. `flutter test`: 420 pass. `dart format`: clean.
- Simulator (iPhone 17 Pro): Home top to bottom, Kids list from its banner,
  product page.

## Fixes, second pass (2026-12-10)

- **App, checkout pickup picker.** "Open today 09:00–18:00" was worked out
  from the phone's clock, not Nairobi time, and ignored closures. It now uses
  `nairobiWallClock()` and says "Closed today · <reason>" on a public holiday
  or one-off closure (the same lookup the Branches tab uses).
- **App, search.** Recent searches (S04 above).
- **Website, every page but Home.** `MainLayout` glued two class names
  together with no space (`min-h-screenpt-[124px]`) on 8 Dec, so pages lost
  their offset below the fixed header and their minimum height. On a phone
  the /shop heading sat behind the header. /about and /eye-care also used a
  shorter offset than the header; one offset now serves every page.
- **Website, /eye-care hero.** A fixed 292px box held 340px of content, so
  the heading was cut off at every width. It now grows, and on a desktop the
  heading fits on two lines.
- **Website, header at 1024–1279px.** "Book Appointment" wrapped onto two
  lines and "Home" touched the logo. Menu text steps down to 16px below
  1280px.
- **Website, /shop.** A sold-out frame led the default order; sold-out frames
  now follow the ones in stock. On a phone the sort menu ran off the right
  edge; the row now wraps.

## Fixes, third pass (2026-12-10)

- **App, search.** Leaving Search with a term still typed saved it from
  `dispose()`, which Riverpod refuses ("Tried to modify a provider while the
  widget tree was building"). The save now runs just after the screen closes,
  and is skipped if the app's providers are already gone. Covered by a test
  that failed before the fix.
- **App, product list (S05).** A Home shape tile opened a list titled "All
  frames" over two wayfarers. The title now names the shape or category when
  it is the only filter (`shopTitleFor`).
- **API, paged lists.** Product lists (admin, shop, curated, search), the
  customer's orders, admin orders, notifications, refunds and the
  cancellation analytics reads sorted only by a column that ties (one
  `created_at` per import or migration, one price for every frame), so offset
  pages repeated some rows and skipped others. `id` now breaks ties. The admin
  product list showed 113 of 120 imported products before.
- **Website.** Product page on a phone had no main photo (its box had no
  height below 1024px since 31 Aug). Cart items on a phone put a 27px name
  beside the price; they now stack. Checkout, booking, order confirmation and
  receipt no longer add a second header-sized gap on top of the layout's.
  `/orders` (the app's Orders path) redirected to a 404; it now opens the
  order history on /profile.
- **Admin e2e setup.** Waited for the 2FA challenge, which no longer appears
  with 2FA off; it now accepts either screen.

## Fixes, fourth pass (2026-12-10)

- **Bag undo note.** "Removed … Undo" never went away: since Flutter 3.32 a
  snack bar with an action stays until tapped. It, the compare toggle and the
  wishlist notes now pass `persist: false` and leave after a few seconds.
- **Booking branch hours.** The branch cards in "Book a visit" listed
  Monday to Saturday and said nothing about Sunday, though every branch opens
  on Sundays (10:00–16:00) and the day picker offers Sunday times. The line
  now always names Sunday, and folds Saturday into "Mon–Sat" when it keeps
  weekday hours. The storefront booking page had the same gap and the same
  fix.
- **Switch colour.** The settings and address-form switches were iOS system
  green beside navy switches elsewhere; the theme now gives adaptive switches
  the brand colour.
- **API under the 1,000-row cap** (not an app screen, but the app reads it):
  product stock figures were cut short when the inventory rows for a page
  passed 1,000; they are now paged.
- Walked without finding a fault: eye test booking steps 1–4 (stopped before
  confirming), Orders list and tracking, Account, empty addresses and the
  address form's checks, notifications.

## Owner answers, 2026-12-10 (fifth pass)

- Eye test is paid at the branch. Booking confirm and booked screens show a
  Payment row ("KES X, paid at the branch" or "Paid at the branch"); the Eye
  test tab card says so. Storefront booking, /eye-care, FAQ and the booking
  SMS (migration 0109) match.
- Prescriptions upload in the background: Send queues the file on the phone
  and the customer can leave. Queue survives a closed app, retries when the
  connection returns, and shows waiting or refused files on "My
  prescriptions" with Retry and Remove. Checked in the simulator: photo sent,
  server row pending, queue folder empty afterwards.
- Storefront Home: built-in hero carousel (photo, frames, try-on, eye test)
  when no banner is uploaded. OPTEX images only.

## Gates (fifth pass, 2026-12-10)

- `flutter analyze`: no issues. `flutter test`: 440 pass. `dart format`: clean.
- API: 784 unit pass, typecheck clean. Web and admin typecheck, web lint and
  Prettier clean.

## Gates (fourth pass, 2026-12-10)

- `flutter analyze`: no issues. `flutter test`: 431 pass. `dart format`: clean.
- API: 784 unit, 441 e2e (36 files) with the local 1,000-row cap on: all
  pass. Typecheck clean.
- Admin: 42/42 Playwright (the payments reconcile tests caught the tab jump
  fixed here; the delivery-zone test matched "450" inside its timestamped zone
  name). All 42 pages fit at 768 and 1024px.
- Storefront: 52 pass, 4 skipped (promo codes off locally, and other
  setting-dependent skips). Lint, typecheck and Prettier clean.

## Gates (third pass, 2026-12-10)

- `flutter analyze`: no issues. `flutter test`: 425 pass. `dart format`: clean.
- API: 780 unit, 440 e2e (36 files): all pass. Lint and Prettier clean.
- Web lint, typecheck and Prettier: clean.
- Simulator: bag → delivery choice → branch picker (Nairobi hours) → chosen
  branch card; shape tile list titled "Wayfarer".
- Admin: all 42 pages open signed in with no failed request and no error text.

## Gates (second pass, 2026-12-10)

- `flutter analyze`: no issues. `flutter test`: 422 pass. `dart format`: clean.
- Web lint, typecheck and Prettier: clean. Storefront e2e: smoke, cookie
  consent, empty cart, newsletter (13) and signed-in checkout, pickup
  tracking, booking, status history, wishlist (12): all pass.
- Simulator: recent searches after a search and back. Browser: /shop,
  /eye-care, /about at 375px and 1440px; header at 1024px.
