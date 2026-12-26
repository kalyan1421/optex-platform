# Loading, error and empty states: every page, all three platforms (26 Dec 2026)

**Status: the faults in the tables below are fixed. The fixes are live on the website since 26 Dec 2026, and in the app from Android build 5. What is left is listed under "Known and left".**

Checked: 39 website pages, and 35 app screens on Android (emulator) and iPhone (simulator). All of it on the local stack with test customers; nothing was ordered, booked or sent on the live sites.

## How it was checked

A small proxy sat between each client and the API and made it misbehave on purpose:

| Case                    | What the customer should see                                                |
| ----------------------- | --------------------------------------------------------------------------- |
| Slow answer             | A loading state, and after a while words that say it is still trying        |
| No answer at all        | The same, then an error with "Try again"                                    |
| Server error (500, 502) | A plain message with "Try again", never technical text                      |
| No connection           | The saved copy where there is one, else "Can't reach OPTEX" and Try again   |
| Empty list              | A page that says it is empty. A list that failed must never look empty      |
| Lost answer             | The order or booking went through but the reply was lost: look before retry |

On top of that: double taps, Back, bad links, expired sign-in, very large text, small phones (320 px), dark mode, sideways (Android only, the iPhone app is upright only).

| Suite, last run before the merge  | Result                                      |
| --------------------------------- | ------------------------------------------- |
| Website, Playwright, vinext build | 196 passed, 4 skipped (promo codes are off) |
| App, `flutter test`               | 590 passed                                  |
| API, unit                         | 810 passed                                  |
| API, end to end                   | 445 passed                                  |

## The most serious faults (all fixed)

| Fault                                                                                                | Where        |
| ---------------------------------------------------------------------------------------------------- | ------------ |
| The order or booking went through, but the customer was told it failed, and could place a second one | Website, app |
| "Nothing was charged" while an M-Pesa prompt could still be on the phone                             | Website, app |
| A guest's cart was lost at sign-in when the server failed at that moment                             | Website      |
| The link in a password-reset email was always refused                                                | Website      |
| One wrong current password signed the customer out                                                   | Website      |
| "Your cart is empty", "No branches", "No records" when the list had only failed to load              | Website, app |
| The next customer on a shared phone could see the last customer's orders                             | App          |
| Deleting and reinstalling the app left the customer signed in                                        | App (iPhone) |
| Old eye numbers were sent with a different prescription photo                                        | App          |
| A press on Sign in before the page's scripts had loaded cleared the form and said nothing            | Website      |

## Landing page navigation

**Website Home**

- Every link on the page opens a real page (a test follows each one).
- "Explore Sale / 30% off" and "Polarised shades" both opened the full shop. They are now "Shop Sunglasses" and "Explore Frames", and open what they say.
- Header, phone menu and footer listed different categories, one of them empty. All three now list only categories with frames in them.
- The phone menu closes after a link, Back, Escape or a tap beside it.
- A new page opens at its top, not part-way down under the header.
- A slow page change shows a progress line.
- Phone numbers and email in the footer can be tapped. The menu and search buttons fit on 320 px phones.

**App Home**: all 28 links were tapped on Android, and every link by an earlier iPhone pass plus a sample on the final build. Swipe back works on iPhone (it did nothing before).

## Website, page by page

"ok" = loading, error, empty and edge cases checked, nothing wrong found.

| Page                                                                                                   | Was wrong, now fixed                                                                                      | Not checked                         |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `/`                                                                                                    | Navigation, see above                                                                                     |                                     |
| `/shop`, `/category/[slug]`                                                                            | Shop link kept old filters; next page left the visitor at the bottom; Try again reloaded nothing          | Broken category photo               |
| `/product/[slug]`                                                                                      | Failed Add to Cart looked like success; missing lens options and failed reviews hidden; unproven promises | An accepted review                  |
| `/search`                                                                                              | An outage said "No results"; `?q=` twice broke the page; second search kept old filters                   |                                     |
| `/compare`                                                                                             | The × did nothing; one frame did not fit a phone                                                          |                                     |
| `/try-on`                                                                                              | Said "added" when it was not; a file that is not a photo was ignored                                      |                                     |
| `/cart`                                                                                                | "Empty" when it failed; zeros while loading; fast taps on + lost; no busy state on Remove                 | A really sold-out line              |
| `/checkout`                                                                                            | Errors off screen; late saved addresses overwrote typing; delivery fee guessed; missing methods hidden    |                                     |
| `/order-confirmation/[orderId]`                                                                        | M-Pesa screen stopped looking after 90 s; payment box vanished at the time limit                          |                                     |
| `/orders/[id]/tracking`                                                                                | Pickup described as delivery; street and county missing; unpaid order could not be paid here              |                                     |
| `/orders/[id]/receipt`                                                                                 | No way to try again                                                                                       | Receipt of a cancelled order        |
| `/payment/pesapal/return`                                                                              | "Payment not matched" when the server was only down; a declined payment not mentioned                     | The real Pesapal page               |
| `/appointments`                                                                                        | "No branches available" on a failure; dead-looking Book button; lost answer                               |                                     |
| `/eye-care`                                                                                            | "Loading branches…" for ever; a guest lost the whole form at sign-in; unreadable values dropped silently  |                                     |
| `/branch-locator`                                                                                      | A failed read was saved as "No active branches"; map text on an empty search                              | The failed state on Cloudflare      |
| `/profile`                                                                                             | Failed sections shown as empty; only 20 orders reachable; one tap cancelled a visit                       |                                     |
| `/profile/addresses`                                                                                   | Error and "No saved addresses" together; "Kisumu, Kisumu"; a crafted link could leave the site            |                                     |
| `/profile/security`                                                                                    | See "most serious faults"                                                                                 |                                     |
| `/profile/prescriptions`, `[id]`                                                                       | No Try again                                                                                              | A list with real issued items       |
| `/wishlist`, `/notifications`                                                                          | "0 saved items" on a failure; Move to Cart lost the frame; fast tabs mixed the lists                      |                                     |
| `/login`, `/signup`                                                                                    | Form missing until scripts loaded; typed text wiped; the page the customer came from forgotten            | A real new account                  |
| `/forgot-password`, `/reset-password`                                                                  | See "most serious faults"; "Verifying…" for ever                                                          | The real email                      |
| `/contact`, newsletter form                                                                            | Phone and email could not be tapped; a press before the page was ready cleared the text                   | A real message or sign-up           |
| `/delivery`, `/faq`, `/privacy`                                                                        | Opening hours and delivery wording from one source; privacy names Cloudflare                              |                                     |
| `/about`, `/account-deletion`, `/newsletter/unsubscribe`, `/orders`, `/returns`, `/terms`, `/warranty` | ok                                                                                                        | `/account-deletion` with a dead API |

`/payment/test` is a test screen, not a customer page.

## App, screen by screen

Same code on both phones. Each screen was opened with a failing server, a silent server, no connection and empty data.

| Screen                       | Was wrong, now fixed                                                                                                          | Android                     | iPhone                        |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ----------------------------- |
| Every screen                 | A minute of grey boxes with no words; web code shown as a message; opening logo replayed; rows read as text by screen readers | ok                          | ok                            |
| Home                         | Links and swipe back                                                                                                          | ok                          | ok                            |
| Shop, category, search       | Raw web word as the title; "Shop all" kept old filters                                                                        | ok                          | ok                            |
| Product                      | Price cut with "…" at large text                                                                                              | Sold out not tried          | Sold out not tried            |
| Bag, checkout                | Error not visible; choices changed silently; Back closed the app; lost answer                                                 | ok                          | ok                            |
| Confirmation, order, receipt | Paid or refunded order asked for payment again; "uuid is expected"; order number cut at large text                            | ok                          | Cancel not tried              |
| Orders                       | Old saved copy shown without saying so                                                                                        | ok                          | ok                            |
| Tracking                     | A failed refresh said nothing                                                                                                 | ok                          | ok                            |
| Sign in, sign up, forgot     | No sign of loading; "Next" went to the eye button                                                                             | Sign-up wait not tried      | Sign-up wait not tried        |
| Account, your details        | Pale email text; saved name not used elsewhere                                                                                | ok                          | ok                            |
| Addresses                    | Sheet closed by a stray tap; name twice; "Kisumu, Kisumu"                                                                     | ok                          | Edit not tried                |
| Wishlist, compare            | Nothing found                                                                                                                 | ok                          | Compare with frames not tried |
| Branches                     | Up to 10 s wait for GPS; "Open now" on a holiday                                                                              | ok                          | Map not tried                 |
| Book a visit, appointments   | Lost answer; visit "in 2 days" that was 3 away; no sign of reloading                                                          | ok                          | ok                            |
| Prescriptions (4 screens)    | New photo missing from the lens steps; "That link has expired" when offline                                                   | No issued one to open       | No issued one to open         |
| Eye care form                | "You have an unfinished form" to someone who never started; impossible lens powers accepted                                   | ok                          | ok                            |
| Notifications, settings      | Repeated asking after a failure                                                                                               | Switches not tried          | Switches not tried            |
| Contact, delete account      | Nothing found                                                                                                                 | Sending, deleting not tried | Deleting not tried            |
| Try on                       | Failed photo access said nothing; buttons cut off sideways                                                                    | No live camera              | No live camera                |
| Page not found               | No way back; showed the raw address                                                                                           | ok                          | ok                            |

## Known and left

Small, or needing a decision. None of them loses an order, a booking or a payment.

**App**

- Android: if the system closes the app while the camera is open, the photo has to be taken again.
- Wishlist: two quick removals where one fails can bring back the wrong frame.
- A try-on link with an unknown frame opens the first frame without saying so.
- The branch map is plain grey with no connection.
- Leaving "Record sent" with Back shows it again the next time.
- If the health-consent rule is switched on (it is off), "Try again" on a refused upload does not ask for consent.
- The review and cancellation sheets can be dragged closed with text in them. The review sheet may be tight on a small phone with the keyboard open.
- Pages in error do not reload by themselves when the connection returns; "Try again" does it.
- Home shows errors on a server fault although it has a saved copy.
- At the largest text size the four stage names of an order almost touch.

**Website**

- An unknown product or category answers with status 200, not 404 (the page itself says "not found").
- Prices kept in a guest's cart or compare list can be old until the cart is opened signed in.
- "Related products" that fail to load are left out without a message.
- The face-tracking download has no time limit.
- Text typed on the contact page before its scripts have loaded can still be lost, very rarely: 3 of 706 tries on an overloaded computer. The scripts start before the browser has read the whole page, React reports error 418 and builds the page again. Other forms were not tried this way.
- "Eldoret" is in the county list, although its county, Uasin Gishu, is there too (app as well).

**Not covered by any test:** the website's error page of last resort (`global-error.jsx`), Safari and Firefox, a real screen reader, the live camera, the real Pesapal page.

## Rules for new pages

- **A failed list is not an empty list.** Use `LoadFailed` / `useLoad` on the website and the shared error view in the app.
- **After an unknown outcome, look before you send again.** `lib/request-outcome.js`, `lib/lost-order.js` and `lib/bookings.js` on the website; the lost-answer checks in checkout and booking in the app.
- **Adding to the cart, "Buy again" and sending a prescription** carry a `requestId` instead, the same one on every try, and the server does it once (migration 0110). `lib/request-id.js` on the website, `RequestIds` in `features/support/request_ids.dart` in the app.
- **Forms in the page's HTML** use `useTypedEarly`, and their submit button is disabled until it answers `true`.
- **Tappable cards in the app** use `ButtonInk`, not `InkWell` (`tappable_cards_test.dart` checks this).
- **Never add or remove a wrapper widget on a condition** around a page: everything under it is rebuilt.
- **Addresses** go through `placeLine` (website) or `addressParts` (app), so a town that is also a county is said once.

## Questions for the owner

1. **Delivery times.** The pages disagree: 1–2 or 3–5 days on products, 1–4, 2–5 and 3–7 at checkout, 2–3 on tracking, 1–2 or 2–4 on `/delivery` and `/faq`. Which are right?
2. **Branch hours.** Is Krishna Park open Mon–Sat 8:00–17:00 and Sun 10:00–16:00?
3. **Booking confirmation.** How soon does the SMS come: "within the hour", "shortly" or "within 2 hours"?
4. **Contact page.** Is "reply within 24 hours" true?
5. **Fees.** Do fittings and consultations cost anything?
6. **Warranty and returns.** What should the product page promise? It now only links to the two policies.
7. **What is in the box.** Does every pair come with a hard case, a cloth and a certificate of authenticity?
8. **Frame claims.** May all frames be called lightweight and anti-reflective? Both lines were taken out.
9. **Privacy page.** Is the new wording that names Cloudflare and Vercel approved?
