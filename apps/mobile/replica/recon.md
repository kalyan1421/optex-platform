# UI/UX reference map — Optex mobile

Reference: the Lenskart iOS app (v7.3.x), walked screen by screen on a real
iPhone through iPhone Mirroring on 2026-12-09, plus its 6 App Store
screenshots. **Layout and behaviour only.** No images, icons, illustrations,
animations or copy from the reference are used in Optex; every label in the
build is written fresh, and icons come from the Phosphor set (MIT).

Personal data seen on the phone (names, addresses, orders, prescriptions) is
deliberately not recorded here.

## Global patterns

| Pattern | What the reference does | Optex decision |
| --- | --- | --- |
| Bottom bar | 5 tabs: Home, Stores, 3D Try on, Eye Test, Orders. Thin outline icons, label under icon, active tab filled + darker. Cart and wishlist live in screen headers, account behind the avatar. | Same structure: Home, Branches, Try-on, Eye test, Orders. Account via avatar in the Home header. |
| Header (Home) | Proximity strip ("nearest store X km · Navigate"), then avatar + delivery promise + location, membership pill, wishlist + bag icons with count badges. | Nearest-branch strip, avatar + "Delivering to" + city, wishlist + bag with badges. No membership pill. |
| Search | Sticky pill under the header; placeholder rotates through example queries; scan + camera icons on the right. Collapses the header above it on scroll. | Sticky search pill, rotating placeholder from category names; no visual search. |
| Section rhythm | Section title (bold) + optional chip, then a horizontal rail or a 4-up tile row. Generous white space, 16 px gutters. | Same. |
| Cards | White, 12–16 px radius, hairline border, no heavy shadow. Promotional cards use full-bleed photos. | Same, from theme tokens. |
| Sticky bottom actions | Product page, lens flow, cart, filters: a white bar with a secondary outline button + a dark primary button. | Same. |
| Bottom sheets | Sort, view mode, exit confirmation, category sub-menus: rounded top, drag handle, title + close X. | Same. |
| Loading | Skeleton placeholders on lists; a small spinner only for in-place reloads. | Shimmer skeletons everywhere a list or page loads. |
| Empty states | Illustration + two-line message + one primary action. | Animated Optex illustrations (drawn in code). |
| Motion | Image → detail hero, sheets slide up, tab icons swap outline→filled. | Same, plus a branded launch animation. |

## Screens

IDs are used by `features.csv` and `build-log.md`.

| ID | Reference screen | Layout and components | States seen | Optex target |
| --- | --- | --- | --- | --- |
| S01 | Launch | Brand mark animates in, then Home. | — | New animated splash route before Home. |
| S02 | Home | Proximity strip · header · sticky search · full-bleed hero carousel with pager · rounded promo carousel · "Eyeglasses" 4 photo tiles (Men/Women/Kids/Try at home) · "Sunglasses" 4 tiles · club banner · "Contact lenses & accessories" tiles · trending portrait cards rail · specials tiles · campaign banner · 2-card spotlight · nearby stores (search + use location) · store benefits 3 tiles · face-scan CTA card · how-to video cards · 2-col collection grid · "For you" rail with chips + product cards · floating promo bubble · dismissible info toast above the tab bar. | loading, filled, signed-in personalisation | `home_screen.dart` rebuilt: strip, header, search, hero, category tiles (from real categories), product rails (trending/new), branch benefits, nearest branch, eye-test CTA. |
| S03 | Category sub-sheet | Bottom sheet from a tile: title + X, promo strip, 2-col image tiles with small tags (age bands), "starting at" price tile. | — | Category tile opens a sheet of sub-filters (gender/shape) that deep-links into the list. |
| S04 | Search | Back + field + camera icon; "trending" list rows (thumbnail, label, fill-query arrow). | empty query | `search_screen.dart`: recent + trending rows, results as list. |
| S05 | Product list | Top bar (back, search, wishlist, bag) · icon segment tabs (Classic / Premium / On sale) · toggle banner · product cards · sticky bottom bar Sort · Filter (n applied) · View. | loading spinner then list | `shop_screen.dart` / `category_screen.dart`: segment tabs, sticky Sort/Filter/View bar. |
| S05a | Product card — list view | Full-width: fit badge, rating chip, wishlist + not-for-me icons, image carousel dots, "view similar", colour dots (+n), name, price + offer line, strike + % off, try-on button, delivery tags. | | `product_card.dart` list variant. |
| S05b | Product card — grid view | 2-col: image, try-on/wishlist icons, rating, name, size tag, delivery tag, strike + % off, price, "Try on" outline button. | | `product_card.dart` grid variant. |
| S06 | Filters | Full screen: title + X, left facet rail with active accent bar, right options (checkbox + label + count; shape facet uses frame silhouette cards), footer Clear all + Apply. | 0..n applied | `filter_sheet.dart` rebuilt as two-pane. |
| S07 | Sort sheet | Bottom sheet radio list: Recommended, Bestsellers, New, Price ↑, Price ↓. | | New sort sheet. |
| S08 | View sheet | Bottom sheet: Tile / List / Grid with icons. | | List / Grid toggle (2 modes). |
| S09 | Product page | Top bar (back, share, wishlist, bag; title appears on scroll) · image carousel + rating chip · media tabs (Photos, Videos, 360°, AR try-on) · name + wishlist · price, strike, % off · delivery tag · chips (in store X km, similar, try at home) · promo + coupon · colour swatches · size S/M/L with mm and fit warning · fit card · delivery & services (location + Change, doorstep ETA with order-within countdown, pickup at nearby store) · try before you buy (nearest store card: address, call, distance, +n stores) · brand story images · trust badges (returns, exchange, warranty) · how-to cards · inspiration grid · ratings histogram + reviews + "read all" · FAQ accordion · product details key/value table · sticky "frame + lens" price bar · sticky Try at home (outline) + Select lenses (primary). | | `product_screen.dart` rebuilt; lens choice moves to S10. |
| S10 | Lens flow 1 — power type | "Add lens details" + 3-step stepper (Power type · Lenses · Add power) · option cards (icon, title, badge, subtitle, chevron): with power, zero power, reading, progressive, frame only · learn-more link. | | New `lens_flow` feature, step 1 from lens option categories. |
| S11 | Lens flow 2 — lenses | Filter chips · lens cards: ribbon tag, video thumb, warranty, title, feature bullets with icons, view details, frame+lens price with strike. | | Step 2 from `lens_options` for the chosen type. |
| S12 | Lens flow 3 — add power | Two groups: "don't know my power" (submit later, home eye test) and "know my power" (saved power, enter manually, upload). | | Step 3: submit later, book eye test, use uploaded prescription, enter manually, upload. |
| S13 | Enter power | "Saving for" profile row · product summary · same-power / cylindrical checkboxes · Rx table Right/Left with dropdowns (SPH, CYL, AXIS, ADD) · Save. | | New manual Rx form. |
| S14 | Leave-flow sheet | "Don't lose progress" bottom sheet: Leave (outline) / Continue (primary). | | Same, on back from steps 2–3. |
| S15 | Cart | Title with item count · promo strip · delivery-promise card (order by X to get it tomorrow) · line card: image + badge, name + remove X, size, lens name ▾ (change lens), lens line, power status ▾ ("submit later"), delivery tag, frame+lens price · offers (applied coupon card with saving + Remove, "view all coupons") · bill details · sticky: deliver-to row with edit pencil, then outline secondary + primary "total • Pay now". Empty: illustration, two lines, sticky "Continue shopping". Item removal shows a small dark toast. | empty, filled | `cart_screen.dart` rebuilt: line card with lens + power status chips, bill, sticky deliver-to + Checkout. |
| S15a | Coupon applied dialog | Centered card: check icon, code applied, amount saved, one button; confetti burst. | | Promo field success → animated check dialog (only when promo codes are on). |
| S15b | Change address sheet | Bottom sheet: "+ Add new address" outline · saved address cards (address, name, phone, delivery tag, Delete / Edit, chevron). Store pickup appears as a saved address named after the store. | | Checkout delivery sheet: **Deliver** (saved addresses) / **Pick up at a branch** (nearest branches). |
| S15c | Remove item sheet | Product image, question, Remove (outline) / Move to wishlist (primary). | | Same: remove or move to wishlist. |
| S13a | Saved powers | "Select saved power" + Manage · "powers for" profile picker · cards: avatar, name, last used date, chevron · where-measured strip · frame thumbnail + Rx table (SPH, CYL, AXIS, PD × Right/Left). | | Lens flow step 3 "use a saved prescription" list. |
| S16 | 3D try-on | Dark full screen: back, Eyeglasses/Sunglasses segment, bag · vertical zoom slider · colour swatch stack · style chips · frame carousel with selected ring + "view similar" · product bar (name, price) · share, View details, Buy now. Loading: dotted face oval + progress bar. | loading, live | `try_on_screen.dart` chrome restyled; keep ML Kit engine. |
| S17 | Stores tab | "Find nearby stores" · search + locate icon · filter chips · store cards: photo, rating chip, name overlay, address, open-till, distance, call button, "Book free eye test". | | `branch_locator_screen.dart` as a tab. |
| S18 | Eye test / home services | Hero (badge, title, line, illustration) · Help link · service photo cards · "how it works" 3-step timeline · trust section · sticky primary CTA. | | `care_hub_screen.dart` as the Eye test tab: book at branch, upload prescription, how it works. |
| S19 | Orders tab | Title + search/wishlist/bag · "purchased for" profile picker · orders grouped by date (items, total, order #) · status card (title, date, check) · item row (name, lens, thumb) · inline star rating prompt. | filled | `orders_screen.dart` as a tab. |
| S20 | Order detail | Order # + placed date + Invoice button · status hero · 2-event timeline + "view all updates" · item card (image, name, size, lens chip, price, price breakup) · rating row · delivery/pickup address card with directions · bill details · billing address · benefits (warranty) · Need help (FAQ, chat). | | `order_detail_screen.dart` restyle. |
| S21 | My profile | Shopping profile (avatars) + rows · 3×2 quick-action grid (orders, membership, saved powers, wallet, credit, QR) · grouped cards: get help, my eyes, at home, gift cards, buy in store, my settings (addresses, notifications), others (FAQ, about, …). | | `account_hub_screen.dart` regrouped: quick grid (Orders, Wishlist, Prescriptions, Appointments, Addresses, Notifications) + grouped rows. |
| S22 | My prescriptions (App Store shot) | Cards per person: name, date, vision type, SPH right/left; selected card raised with radio. | | `prescriptions_screen.dart` restyle. |
| S23 | Returns policy (App Store shot) | Dark hero, icon list of promises, eligibility bullets. | | Policy content screen (from `/content` policies). |
| S24 | Membership (App Store shot) | Dark benefit cards. | | **Out of scope** (no Optex membership). |

## Not captured

- Payment step: not opened, because "Pay now" may create an order on the
  account. Optex keeps its own payment step (M-Pesa, Pesapal, COD).
- Live try-on: the phone camera cannot run through iPhone Mirroring; the
  controls were captured without a camera feed.
- Launch animation timing (iPhone Mirroring cannot relaunch the app in the
  background). Optex splash: ~1.2 s logo reveal, then fade to Home.
