# Storefront phone audit — 10 Dec 2026

**Status (10 Dec 2026): Phases 1 and 2 approved and done, except the items below. Phase 3 not started (needs approval).**

- **Phase 1 fixed:** C1–C8, C11, C13–C19. C15 took the "rename" option: the profile card is now "Try frames on" and opens `/try-on`. C19 covers the header icons (44 px) and footer links (45 px tall).
- **Phase 2 fixed:** R1–R4 and R6–R20.
  - R5 (shop count) did not reproduce: the count and every "All" facet say 25.
  - R20: the VAT label waits on the owner's answer about whether prices include VAT.
- **Still open:**
  - C9 (an `/orders` page) and C10 (guest booking) need build work.
  - C12 needs the owner's delivery promise.
  - Shared `Button`, `Input`, `Chip`, `ScrollTabs` and `SectionHeader` parts are not built yet; `ProductCard`, `Price` and `AddToCartButton` are.
- **Phone walk at 360 px, after Phase 2 vs after part of Phase 1** (51 pages, dev build):

  | Measure                       | Before    | After                                                |
  | ----------------------------- | --------- | ---------------------------------------------------- |
  | Wider than the screen         | 2         | 0                                                    |
  | Tap targets under 24 px       | 1,075     | 166                                                  |
  | Tap targets under 44 px       | 461       | 178                                                  |
  | Text under 12 px              | 110       | 6                                                    |
  | axe contrast failures (nodes) | 536       | 354 (signed-out pages 205 → 43 after the footer fix) |
  | Pages with no `h1`            | 2         | 0                                                    |
  | Home height                   | 15,519 px | 8,305 px                                             |
  | Branch locator height         | 11,024 px | 10,341 px                                            |

  The 6 small-text items are the decorative eye chart on the Home hero (hidden from screen readers) and two tab labels fixed after the run. The overlap count rose because the checker measured the clamped third line of card titles; the clamp now sits on the link itself, and a second signed-out walk found 5 overlaps, all inline links that wrap. After that walk the footer text went from 40 % to 70 % white and the red Subscribe button and header badges to the darker red (`danger`), which took the signed-out pages from 205 contrast failures to 43.

## How it was checked

- **Pages:** 51 storefront pages, signed out and signed in. That includes a real cash-on-delivery order (cart, checkout, confirmation, tracking, receipt) on the local stack with test data.
- **Widths:** 360 px and 390 px, Chromium phone emulation (touch on).
- **Automatic checks on every page:**
  - axe-core 4.13 (WCAG 2.2 AA)
  - content wider than the screen
  - tap targets under 44 px and under 24 px
  - text under 12 px
  - text drawn on top of other text, and text cut off by its box
  - broken images
  - console errors and failed requests
  - load time
- **Screenshots:** one of the first screen and one of the whole page, taken after scrolling to the bottom so lazy images loaded.
- **Not covered:** dev build only, so speed numbers are rough (the 8 Dec audit measured a production build). The round "N" badge in screenshots is the Next.js dev tool, not part of the site. No real iPhone or Android device yet (see the test plan).

Scripts and screenshots: `/private/tmp/claude-501/s/503138931619/scratchpad/phone-audit*` (temporary).

---

## Part 1 — Design critique

### Overall impression

The site works end to end on a phone: you can browse, choose lenses, check out with cash on delivery, track an order and book an eye test. The empty states and the cookie banner are good.

What lets it down is a **lack of a system**: 98 different hex colours and 18 inline font sizes in the components, five product-card designs, two navies and two "primary" colours. On top of that are about a dozen places where text is cut off, overlaps or runs off the screen at 360 px.

The biggest opportunity is a shorter Home page with one product card design, and one button and input style everywhere.

### Usability

| Finding                                                                                                 | Severity    | Recommendation                                                                                     |
| ------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------- |
| Footer newsletter email box collapses to about 16 px tall on every page                                 | 🔴 Critical | Fix the flex rule (see C6)                                                                         |
| Login and sign-up squeeze the form into about 180 px; placeholders cut, "Sign Up" link breaks           | 🔴 Critical | Smaller page and card padding on phones                                                            |
| Prices and totals run off the screen at checkout and on order tracking                                  | 🔴 Critical | Let prices wrap under the name, or stack the row                                                   |
| `/orders` sends a signed-in customer to `/profile`; order history is about 5 screens down               | 🔴 Critical | Give orders their own page (needs build work)                                                      |
| "Book an eye test" on Home and on every branch card leads a signed-out visitor straight to a login wall | 🔴 Critical | Say "Sign in to book" on the button now; let guests choose a branch first later (needs build work) |
| Delivery time differs on three pages (1–4, 1–2/3–5, 2–3 days)                                           | 🔴 Critical | One source of truth (the delivery options API)                                                     |
| Checkout field hints are British ("London", "EC1V 2NX"); typed values are the same grey as hints        | 🔴 Critical | Kenyan hints; dark text for values                                                                 |
| "Secure Checkout Powered by OptiPay" names a payment service that doesn't exist                         | 🔴 Critical | Say what is really accepted                                                                        |
| Payment method shows as the raw code "Cod"                                                              | 🟡 Moderate | Use the label map the confirmation page already has                                                |
| Booking step 1 is a list of 28 branch cards (about 9 screens) with no search                            | 🟡 Moderate | Reuse the branch locator's search box                                                              |
| Home is 15,500 px long (20 screens) with three near-identical product rows                              | 🟡 Moderate | Cut to one product row and one "Trending" row                                                      |
| Product names cut to "Full Rim Rectangle…" on every card, so no two frames can be told apart            | 🟡 Moderate | Two lines, and lead with brand and colour                                                          |
| Profile page has four separate ways into prescriptions and a raw "Choose File" control                  | 🟡 Moderate | One list of account sections                                                                       |
| The Home "Contact Lens" tab shows an empty state because the shop sells none                            | 🟡 Moderate | Hide the tab until there is a category                                                             |
| Notifications page took about 15 s to load (dev build)                                                  | 🟡 Moderate | Check on production and add a skeleton                                                             |
| "Cash on delivery" and "Pay on delivery" chips side by side on the confirmation page                    | 🟢 Minor    | Keep one                                                                                           |

### Visual hierarchy

- **What draws the eye first:** the full-bleed hero photo and its headline. That is right for Home. On product pages it is the 32 px, three-line product name, which pushes the price and "Add to Cart" off the first screen. That is wrong: the price and the lens choice should be visible without scrolling.
- **Reading flow:** Home reads hero → tabs → three product rows → try-on → face shapes → why us → testimonials → promo → final call to action. The three product rows look alike, so the page feels like it repeats itself before reaching the try-on and eye-test sections, which are the shop's real differentiators.
- **Emphasis:** red and navy both act as the main action colour. On one screen "Add to Cart" (red), "Continue to Delivery" (navy) and "Place Order" (dark red) compete, so nothing reads as _the_ next step.

### Consistency

| Element       | Issue                                                                                                                  | Recommendation                                                       |
| ------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Colour        | 98 distinct hex values in `app/` and `components/`. `#141776` (151 uses) and `brand-blue #2E3192` (34) are two navies. | One navy token; text colours as tokens                               |
| Typography    | 18 inline font sizes (13.5, 20.25, 16.2, …); 194 inline `fontSize` styles                                              | A 7-step type scale                                                  |
| Product cards | 5 designs: three on Home, one-column "Add to Cart" on Shop, two-column "View" on category pages                        | One `ProductCard`, two columns on phones                             |
| Prices        | "KES 3,500", "KES 3,500.00", "KES" stacked over the number, an 8 px "KES"                                              | One `Price` component: "KES 3,500"                                   |
| Buttons       | Pills, rectangles, red, navy, dark red, outline; heights from 21 px ("Shop Now") to over 50 px ("Place Order")         | One `Button` with primary, secondary and ghost; 48 px tall on phones |
| Inputs        | Grey pills (checkout), underline-only (contact), pill with icon (sign-up), 16 px tall (newsletter)                     | One `Input`: 48 px tall, bordered, dark value text                   |
| Hours         | "9am – 6pm" (branch locator) and "09:00–18:00" (booking) for the same branch                                           | One formatter                                                        |
| Page titles   | Category pages say "Eyeglasses" three times (hero, breadcrumb, heading)                                                | Hero only                                                            |

### Accessibility

- **Colour contrast:** fails. axe found 536 text nodes on 43 of 51 pages. The main causes:
  - footer legal text `text-white/40` on dark
  - small white text on brand red `#E53935` (4.2:1; fails under 18.7 px bold)
  - `gray-400` captions and brand labels (2.5:1)
  - red search text on navy (2.5:1)
  - future steps on order tracking
- **Touch targets:** fail.
  - Footer links are 18 px tall, about 20 per page.
  - Header icons are 36 × 36 and the menu button 40 × 40.
  - Carousel dots are 12 × 12.
  - Home "Shop Now" pills are 71 × 21.
  - Show-password buttons are under 24 px.
  - "Show on map" pills are under 44 px tall.
- **Text readability:** the "KES" prefix is 8 px; category tile labels, chips and status pills are 11 px. Inputs under 16 px (the newsletter box is 14 px) make iPhone Safari zoom the page when tapped.
- **Other axe results:**
  - an unlabelled checkbox on sign-up
  - the tracking items table scrolls sideways but can't be reached by keyboard
  - no page heading on checkout or the receipt

### What works well

- Empty states (cart, wishlist, compare, notifications, search with no results, 404) are friendly, say what to do next and have a button.
- Checkout is a clear three-step accordion with a visible test-payments notice, and cash on delivery works.
- Order tracking shows each stage with its date.
- No page has broken images, console errors or failed requests (other than the intended 404).
- The cookie banner offers "Essential only" as an equal choice.
- The FAQ, the account deletion page and the try-on intro are short and clear.

### Priority recommendations

1. **Fix what is cut off or broken at 360 px** (Phase 1, items C1–C8). These are visible on the first screen of key pages (checkout, cart, login, product, tracking) and most are one-line CSS fixes.
2. **Fix what is untrue or inconsistent** (C11–C16): delivery days, the "OptiPay" badge, British field hints, the "Cod" label, the "clinical-grade AR fitting" card and the empty "Contact Lens" tab. These cost trust at the point of payment.
3. **Introduce five shared parts and use them everywhere**: Button, Input, ProductCard, Price and one colour and type scale. This removes most of the consistency and contrast failures in one pass, rather than page by page.

---

## Part 2 — Design audit plan

### Phase 1 — Critical (breaks layout, misleads, or blocks a task)

| ID  | Page                        | Issue                                                                                                                                                        | Fix                                                                                                                   | Where                                                                                       |
| --- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| C1  | Cart                        | "Proceed to Checkout" (20.25 px Poppins) wraps onto two lines and touches the button's left edge: no side padding                                            | 16 px label, `w-full h-12 px-6`; use the shared Button                                                                | `app/cart/page.jsx` ~676–686                                                                |
| C2  | Checkout                    | At 360 px the Order Summary price (`whitespace-nowrap`) runs to 371 px, past the screen edge; no page heading                                                | Allow wrap or stack the price under the name; make "Checkout" an `h1`                                                 | `app/checkout/page.jsx` (summary line items)                                                |
| C3  | Product                     | "30-Day Returns" is drawn on top of the Features and Specifications tabs (360 and 390 px); the tab bar is cut off ("Sh…")                                    | Give the tabs a horizontal scroller with `overflow-x-auto` and `scroll-snap`, and space above them                    | `app/product/[slug]/page.jsx` ~500–552, `components/product/ProductTabs.jsx`                |
| C4  | Order tracking              | The items table and order total sit in a sideways-scrolling box that opens with the prices off-screen ("KES 4…", "KE"); the box can't be reached by keyboard | Replace the table with stacked rows on phones; `tabIndex=0` and a label if a scroller stays                           | `app/orders/[id]/tracking/page.jsx`                                                         |
| C5  | Search                      | The "Search" button label is cut off by the rounded field (360 and 390 px); at 360 px "View All Products" runs off screen (207–363 px)                       | Put the link on its own line; size the search button inside the field                                                 | `app/search/page.jsx`, `components/search/SearchResults.jsx:166`                            |
| C6  | Every page (footer)         | Newsletter email box collapses to about 16 px tall on phones. Cause: `flex-1` inside a `flex-col` row makes the flex basis 0, which overrides `h-[46.6px]`   | Change the input's `flex-1` to `sm:flex-1`, and use 16 px text so iPhone doesn't zoom                                 | `components/layout/NewsletterForm.jsx:76`                                                   |
| C7  | Login, Sign-up              | Page padding `px-[54px]` plus card padding `px-[36px]` leaves about 180 px for the form; "Forgot Password?" wraps beside its label; "Sign Up" breaks         | `px-4` page and `px-5` card below `sm`; radius 24 px; "Forgot password?" under the field                              | `app/login/page.jsx:118,148`, `app/signup/page.jsx` (same pattern)                          |
| C8  | Contact                     | Hero text sits over the doctor photo and is unreadable; form inputs are borderless lines about 20 px tall                                                    | Text on a solid panel below `md`; use the shared Input                                                                | `app/contact/page.jsx` ~100–200                                                             |
| C9  | Orders                      | `/orders` redirects to `/profile`; history is the last card                                                                                                  | **Needs build work:** a real `/orders` list page, linked from the header and profile                                  | outside design scope                                                                        |
| C10 | Booking                     | Signed-out visitors meet a login wall before choosing anything                                                                                               | Now: label buttons "Sign in to book". **Later, build work:** let guests pick branch and time, then sign in to confirm | `app/appointments/page.jsx`, `components/home/*`, branch locator                            |
| C11 | Checkout                    | Hints "London", "EC1V 2NX", "123 Vision Avenue"; typed values are grey like hints                                                                            | Hints "Westlands", "00100", "Apartment, street"; values `text-gray-900`, hints `gray-500`                             | `app/checkout/page.jsx:1036–1087`                                                           |
| C12 | Product, Checkout, Tracking | Delivery promise is "1–4 business days", "Nairobi 1–2, other counties 3–5" and "2–3 business days within Nairobi" on three pages                             | One text from `GET /api/delivery/options` (zones already carry it)                                                    | `components/product/ProductTabs.jsx:149`, `app/orders/[id]/tracking/page.jsx:570`, checkout |
| C13 | Cart                        | "Secure Checkout Powered by OptiPay": no such provider                                                                                                       | "Pay with M-Pesa, card or cash on delivery"                                                                           | `app/cart/page.jsx:712`                                                                     |
| C14 | Tracking, Profile           | Payment shows as "Cod" (`capitalize` of the code)                                                                                                            | Share the `PAYMENT_BADGE` label map from the confirmation page                                                        | `app/orders/[id]/tracking/page.jsx:390`, profile order table                                |
| C15 | Profile                     | "Virtual Lens Calibration … clinical-grade AR fitting / Launch Diagnostic Fit" describes something the site does not do (it opens try-on)                    | Rename to "Try frames on" with honest copy, or remove                                                                 | `app/profile/page.jsx` ~880–895                                                             |
| C16 | Home                        | "Contact Lens" tab in Featured Collection shows an empty state; no contact lenses are sold                                                                   | Hide the tab while no matching category exists                                                                        | `components/home/FeaturedCollectionTabs.jsx:25`                                             |
| C17 | Home                        | "Try Before YouChoose": the `<br>` is hidden below `xl` and there is no space                                                                                | `Try Before You{' '}<br className="hidden xl:block" />Choose`                                                         | `components/home/VirtualTryOn.jsx:31–33`                                                    |
| C18 | Sitewide                    | Contrast failures (536 nodes)                                                                                                                                | Text tokens below; red buttons with small text use `#C62828`                                                          | see design-system updates                                                                   |
| C19 | Sitewide                    | Tap targets under 44 px (header icons, footer links, dots, pills, eye icons)                                                                                 | 44 × 44 minimum hit area; footer links `py-2.5`                                                                       | `components/layout/Navbar.jsx`, `Footer`, carousels                                         |

### Phase 2 — Refinement (consistency and rhythm)

| ID  | Page                         | Issue                                                                                                             | Fix                                                                                                                             |
| --- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Home                         | 15,500 px; Featured Collection, Trending Now and Featured Products are three product rows with three card designs | Keep the tabbed row (minus Contact Lens) and Trending; drop `FeaturedProducts` from `app/page.jsx`; face shapes as a 2 × 2 grid |
| R2  | Shop, Category, Home, Search | Five product card designs                                                                                         | One `ProductCard`: image, brand, two-line name, price, heart. Two columns on phones                                             |
| R3  | Every card                   | Names truncated to the identical "Full Rim …" prefix                                                              | Two lines (`line-clamp-2`); show brand and colour under the name                                                                |
| R4  | Shop                         | One card per row, about 370 px each (12 products is about 4,400 px)                                               | Two columns as on category pages                                                                                                |
| R5  | Shop                         | "Showing 1–12 of 26 products" while the filter says "All (25)"                                                    | Counts from the same list (`components/shop/ShopBrowser.jsx:130`); check which product has no category                          |
| R6  | Category                     | Title three times                                                                                                 | Drop the second heading under the breadcrumb                                                                                    |
| R7  | Sitewide                     | Five price styles; 8 px "KES"                                                                                     | `Price` component; "KES" the same size as the number                                                                            |
| R8  | Sitewide                     | Two navies (`#141776`, `#2E3192`); red and navy both used as the primary action colour                            | One navy; navy = primary action, red = sale and alerts only                                                                     |
| R9  | Booking, Branches            | Hours in two formats                                                                                              | One `formatHours()`; "9:00–18:00"                                                                                               |
| R10 | Booking step 1               | 28 cards, no search                                                                                               | Search box and "Near me" (the locator already has both)                                                                         |
| R11 | Branch locator               | 11,000 px; five actions per card; a stray "OpenStreetMap" label                                                   | Card: name, area, today's hours, "Book" and "Directions"                                                                        |
| R12 | Product                      | Breadcrumb repeats the full product name on three lines                                                           | Hide the last breadcrumb item on phones                                                                                         |
| R13 | Product                      | "Premium Packaging" block indented off the grid; 32 px "Customer Reviews" over an empty state                     | Align to the grid; one line "No reviews yet" with a "Write a review" link                                                       |
| R14 | Profile                      | 12 stacked cards; four ways into prescriptions; native file input; barcode customer ID                            | List rows: Orders, Prescriptions, Appointments, Addresses, Security, Sign out                                                   |
| R15 | Order confirmation           | "Cash on delivery" and "Pay on delivery" chips                                                                    | One chip                                                                                                                        |
| R16 | Receipt                      | Order number and prices break across lines; no page heading                                                       | Stack the header; item rows as name over "1 × KES 3,500"                                                                        |
| R17 | Search                       | Red query on navy (2.5:1)                                                                                         | White query, underline accent                                                                                                   |
| R18 | Home                         | Oval and Heart face shapes show a grey placeholder icon; Round and Square hotlink `images.unsplash.com`           | Own images, hosted in `public/` (`components/home/FaceShape.jsx:8–38`)                                                          |
| R19 | Sitewide                     | Text under 12 px (chips, captions, KES)                                                                           | 12 px minimum; 14 px for body                                                                                                   |
| R20 | Cart, Checkout               | "Estimated Tax" and "Estimated Shipping" on the final total                                                       | "VAT (16%)" and "Delivery" (VAT wording waits on the owner's answer)                                                            |

### Phase 3 — Polish

| ID  | Area          | Change                                                                                                 |
| --- | ------------- | ------------------------------------------------------------------------------------------------------ |
| P1  | Menu          | Full-height sheet with a dimmed backdrop; today the page behind shows below the panel                  |
| P2  | Footer        | About 2.5 screens on phones; collapse the four link groups into accordions                             |
| P3  | Carousels     | 8 px dots inside a 44 px hit area; pause control visible                                               |
| P4  | Loading       | Skeletons for notifications, orders and booking (the pages that take more than 6 s in dev)             |
| P5  | Errors        | One alert style (the newsletter unsubscribe error is a red paragraph; the contact form uses a red box) |
| P6  | Auth pages    | A "Back to shop" link (no header on login and sign-up)                                                 |
| P7  | Tracking      | Future steps in `gray-500`, not `gray-300`                                                             |
| P8  | Cookie banner | Two-line bottom sheet so it covers less of the first screen                                            |
| P9  | Dark mode     | Not supported; nothing to audit                                                                        |

### Design-system updates (proposed tokens)

Add to `apps/web/app/globals.css` `@theme`, then replace hardcoded values as each component is touched:

```css
--color-brand-navy: #2e3192; /* the one navy; replaces #141776 and #2E3192 */
--color-brand-red: #e53935; /* decorative, large text only */
--color-action-danger: #c62828; /* red with small white text: 5.6:1 */
--color-text-primary: #1a1a2e;
--color-text-secondary: #464652; /* 9.3:1 on white */
--color-text-muted: #5f6070; /* 6.2:1 on white, 5.7:1 on #F4F6F8 */
--color-border-subtle: #e5e7eb;
--text-xs: 12px;
--text-sm: 14px;
--text-base: 16px;
--text-lg: 18px;
--text-xl: 20px;
--text-2xl: 24px;
--text-3xl: 32px;
/* spacing on a 4 px grid: 4 8 12 16 20 24 32 40 48 64 */
```

New shared parts in `components/ui/`:

- `Button` (`primary` navy, `secondary` outline, `ghost`, `danger`; 48 px tall on phones, 44 px minimum)
- `Input` (48 px, 1 px border, 16 px text, label above, error below)
- `ProductCard`
- `Price`
- `Chip`
- `ScrollTabs`
- `SectionHeader`

Rule: no raw hex or `px` font size in components; a missing value becomes a token first.

### Implementation notes

- Work one phase at a time. After each phase, re-run the phone walk and attach before and after screenshots.
- C1–C8, C11, C13, C14, C16 and C17 are small, independent edits; each can be checked in one screenshot.
- C9, C10 (guest booking) and C12 (delivery text from the API) touch behaviour, so they go to the build backlog rather than the design pass.
- The token swap (R8) is mechanical but wide (151 uses of `#141776`); do it file by file with a screenshot diff.
- Keep the `xl` desktop breakpoint rules from CLAUDE.md; every change here is phone-first and must not move the 1,440 px layout.

---

## Part 3 — Testing strategy (storefront at phone size)

### Where we are

- **Have:**
  - 21 Playwright specs that cover the flows (checkout, payments, booking, wishlist, newsletter, try-on, tracking, password reset and others)
  - one project, `Desktop Chrome`, 1280 × 720
  - API e2e and unit suites behind every deploy
- **Gaps:**
  - no test runs at phone width
  - no accessibility check in CI
  - no screenshot comparison
  - nothing checks that the same fact (delivery days, payment label, hours) reads the same on every page
  - no real-device pass

Every issue in Parts 1 and 2 got past the current suite because of those gaps.

### What to test, and how

| Area                    | Test type                                                                                                                                                                                                          | How                                                                                                                                                                                                                                                                                                                       | Target                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Layout at phone width   | Playwright, new `phone` project (360 × 780 and 390 × 844, `isMobile`, `hasTouch`)                                                                                                                                  | For every route in a shared route list: no content wider than the screen, no text cut off by its box, no text on top of other text (the three checks from this audit's walk, as helpers in `e2e/lib/layout.ts`)                                                                                                           | All routes, both widths, zero findings                 |
| Tap targets             | Same project                                                                                                                                                                                                       | Every button, link and input outside running text is at least 44 × 44, with a small allowlist for inline links                                                                                                                                                                                                            | Zero below 24 px; zero below 44 px for primary actions |
| Accessibility           | `@axe-core/playwright` on every route, both widths                                                                                                                                                                 | Fail on any `serious` or `critical` rule. Colour contrast starts as a recorded baseline (536 today) that may only go down                                                                                                                                                                                                 | Serious/critical: 0 now. Contrast: 0 after Phase 2     |
| Key journeys on a phone | Playwright flow specs in the `phone` project                                                                                                                                                                       | (1) browse → product → lens → cart → cash-on-delivery checkout → confirmation → tracking; (2) sign up → sign in → profile; (3) book an eye test signed in, and signed out (expect the sign-in step); (4) search → filter → product; (5) menu opens, traps focus, closes on Escape; (6) newsletter sign-up from the footer | 6 journeys, both widths                                |
| Visual regressions      | `toHaveScreenshot` at 390 px for 12 screens (Home first screen, Shop, Category, Product, Cart, Checkout, Confirmation, Tracking, Booking step 1, Login, Profile, Footer), dynamic parts masked                     | Linux only, in CI, with seeded data                                                                                                                                                                                                                                                                                       | 12 baselines; any diff over 0.2 % fails                |
| Copy consistency        | Small unit tests on shared helpers (`formatKes`, `paymentLabel`, `formatHours`, the delivery promise text) plus one e2e that reads the delivery text on product, checkout and tracking and expects the same string | Vitest or `node:test` for helpers                                                                                                                                                                                                                                                                                         | Each helper 100 % branch coverage                      |
| Speed                   | Lighthouse CI (mobile profile, slow 4G) on a production build: Home, Shop, Product, Checkout, Booking                                                                                                              | Budgets: LCP < 2.5 s, CLS < 0.1, total JS < 300 KB on Home                                                                                                                                                                                                                                                                | Warn first, then fail after Phase 2                    |
| Real devices            | Manual checklist before each release: iPhone SE or 13 mini (Safari), a mid-range Android at 360 px (Chrome)                                                                                                        | Checks emulation misses: input zoom, the address bar resizing the page, the keyboard covering fields, camera try-on                                                                                                                                                                                                       | One pass per release, notes in the release PR          |

### Example test cases

1. **Newsletter box height** — on `/`, the footer email input is at least 44 px tall at 360 px. _Fails today: about 16 px._
2. **Checkout totals fit** — after adding one frame, every price in the Order Summary sits inside the viewport. _Fails today: right edge at 371 px._
3. **Cart button label fits** — the "Proceed to Checkout" text sits inside its button's box.
4. **Payment label** — a cash-on-delivery order shows "Cash on delivery" on confirmation, tracking and profile, never "Cod".
5. **Delivery promise** — the delivery days on the product page, checkout and tracking are the same string.
6. **Login form width** — at 360 px the email input is at least 280 px wide.
7. **No empty tabs** — each Featured Collection tab on Home shows at least one product or is not rendered.
8. **Signed-out booking** — tapping "Book an eye test" on Home as a guest leads to sign-in _with the booking named_ and returns to the booking after sign-in.
9. **Menu focus** — opening the menu moves focus inside it; Tab stays inside; Escape closes it and returns focus to the menu button.
10. **axe** — no serious or critical violations on `/checkout` with one item in the cart, at both widths.

### Rollout

1. Turn the temporary walk (`e2e/_phone-audit.spec.ts`) into `e2e/phone-layout.spec.ts` plus `e2e/lib/layout.ts`, add the `phone` project, and run it in the CI smoke job. It starts with today's findings marked `test.fail()`, each linked to its plan item, so it goes green as items are fixed.
2. Add axe with the contrast baseline.
3. Add the six phone journeys.
4. Add screenshot baselines after Phase 2 lands (before that they would only record today's issues).
5. Add Lighthouse CI as a warning; make it blocking after Phase 2.
