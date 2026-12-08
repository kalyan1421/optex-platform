# SPEC-12 — Wave 5: remaining missing features

**Date:** 2026-12-09 · **Status:** Approved to build (user, 9 Dec) · **Roadmap:** [../ROADMAP-2026-12-09.md](../ROADMAP-2026-12-09.md)
**Base branch:** `feature/launch-readiness` @ `8919cdc`

## Problem statement

The launch scope is mostly built, but some gaps are still visible to customers and staff:

- Order tracking shows invented dates.
- Staff cannot export customers or appointments, or bulk-load products.
- The owner has no branch profitability or clinic utilisation view.
- The site has placeholders ("Newsletter coming soon", testimonials hidden).
- Delivery is one flat fee, although the owner asked for pickup stations and Nairobi-only rules.
- The app is missing a few web features.

Each gap either breaks trust ("why does my order say it shipped at 9:02 when I placed it at 9:02?") or pushes staff to work in spreadsheets.

## Goals

1. Every order stage shows the real time it happened, on web and in the app (0 placeholder dates).
2. Staff can get every admin list out as CSV and load a catalogue of 100+ products from one CSV in under 5 minutes.
3. The owner sees profit, ROI and break-even per branch, and optometrist utilisation, without a spreadsheet.
4. No "coming soon" or hidden placeholder text is left in the storefront or the app.
5. Delivery fees follow configured zones and pickup stations. With nothing configured, today's flat-fee behaviour is unchanged.

## Non-goals

- **Infrastructure, hosting, domain and store publication:** paused by the user's decision.
- **Live payment keys and any payment-provider work:** paused by the user's decision.
- **eTIMS, and Google and Apple sign-in:** need owner credentials and a signed quote.
- **Marketing email campaigns (sending newsletters):** we collect subscribers only. Sending needs a provider decision.
- **Courier API integration (Wells Fargo tracking):** no API access; stations are entered by hand.

## Shared conventions (all slices)

- Migrations go in `Backend/supabase/migrations`, numbered in the slice's range: A `0098`, B `0099`, C `0100–0101`, D `0102–0103`, E `0104–0105`, F `0106–0107`.
  - New tables follow the 0025 pattern: RLS enabled with zero policies (service-role only). Public reads go through the API.
  - Seed nothing that pretends to be owner data.
- Admin routes are guarded by `PermissionsGuard` with a permission row. Grant new permissions in the migration, following the 0025 matrix:
  - `super_admin` gets all of them;
  - the obvious role also gets each one (e.g. `marketing` gets content and newsletter, `accountant` gets P&L).
- Every admin mutation writes `AuditLogService.record()`.
- Supabase errors go through `toHttpException`.
- **`packages/api-client`:** add methods and types in a block commented `// SPEC-12 <slice letter>`.
- **Admin UI:**
  - add pages under `apps/admin/app/(authed)/…`;
  - map each route in `lib/route-permissions.ts`;
  - add a sidebar entry;
  - follow the existing component style.
- CSV: reuse the existing export approach (see `reports.controller.ts` and `ops.controller.ts`). UTF-8 with BOM and a header row; values that start with `=`, `+`, `-` or `@` are prefixed with `'` (formula injection guard).
- **Tests per slice:** one API e2e spec (`apps/api/test/*.e2e-spec.ts`) and unit tests for pure logic. Add a Playwright spec where the UI is new and testable. Run `pnpm -r typecheck` and `pnpm -r lint`, plus `flutter analyze` and `flutter test` for mobile.
- Update CLAUDE.md's migration table with one row per slice.

---

## A. Order status history

**Stories**

- As a customer, I want to see when my order was received, packed, dispatched and delivered, so I know where it is.
- As staff, I want each status change recorded with who made it, so disputes can be settled.

**P0**

- [ ] Table `order_status_history(id, order_id, from_status, to_status, changed_at, actor_type: customer|staff|system, actor_id null, note null)`, written by a trigger on `orders.status` change and on insert. Backfill one row per existing order at `created_at`, plus its current status at `updated_at` if different.
- [ ] `GET /orders/:id/tracking` (and the admin order detail) returns `history: [{status, at}]`. The trigger records the actor via a session setting the API sets per request (`set_config('app.actor_id', …)` inside an RPC), or falls back to `system`.
- [ ] The web tracking page (`apps/web/app/orders/[id]/tracking/page.jsx`) and the mobile order tracking screen show the real date per reached stage. Stages not yet reached show no date. The fake `updated_at` fill is removed.
- [ ] Admin order detail shows the history list.

**Accept:** Given an order moved received → processing → shipped, when the customer opens tracking, then three stages show three distinct real timestamps.

## B. Admin data tools

**P0**

- [ ] CSV exports with filters matching the list:

  - customers (`GET /admin/customers/export`);
  - appointments (`/admin/appointments/export`);
  - analytics metrics for the selected range;
  - audit log (`/admin/audit-log/export`).

  Branch scoping applies exactly as on the list endpoints. Each export is a button on its admin page.

- [ ] **Product CSV bulk import** at `POST /admin/products/import?dryRun=true|false`:
  - columns: sku, name, slug, category, gender, shape, material, colour, price_kes, stock per branch (optional), active;
  - dry run returns per-row errors and a summary;
  - commit is all-or-nothing in one transaction (RPC) and upserts by sku;
  - the admin Products page has an Import dialog with a template download, a dry-run preview, then Commit.
- [ ] **Image resize on upload:**
  - `sharp` in the API converts uploads to WebP at 1200, 800, 400 and 200 px wide;
  - the original is kept;
  - the 1200 is stored as the main image URL and the sizes alongside (column or JSON);
  - the storefront uses the right size where it already picks images.
- [ ] The admin dashboard gets a custom date range (from/to) next to the 7D/30D/90D presets, using the existing metrics endpoint (extend it to accept `from` and `to`).

**Accept:** A 120-row CSV with 3 bad rows: dry run lists the 3 rows with reasons and commits nothing. After fixing them, commit creates or updates 120 products.

## C. Branch P&L and clinic utilisation

**P0**

- [ ] Table `branch_costs(id, branch_id, kind: capex|opex, category, amount_kes, incurred_on, recurring_monthly bool, note)`, with admin CRUD at `/reports/branch-costs`. Permission `finance.costs` goes to super_admin and accountant.
- [ ] `GET /admin/reports/branches/pnl?from&to` returns, per branch:

  - revenue net of refunds;
  - COGS (reuse margin logic from 0092);
  - gross margin;
  - opex in the period (recurring monthly entries pro-rated by day);
  - operating profit;
  - capex to date;
  - ROI = cumulative operating profit ÷ capex;
  - break-even month estimate = capex ÷ average monthly operating profit over the last 3 months. Show it as "not yet profitable" when that average is ≤ 0.

  The admin report page has a table and CSV export.

- [ ] `GET /admin/reports/clinic-utilisation?from&to&branchId` returns, per optometrist and branch:

  - available slots (from schedules, leave and closures, reusing `slot-availability.ts`);
  - booked, completed and no-show counts;
  - utilisation % (booked ÷ available);
  - no-show %.

  The admin report page has a table and CSV export.

**Accept:** A branch with KES 1,200,000 capex and a KES 100,000 monthly operating profit shows ROI 8.3% after one month and break-even in about 12 months.

## D. Content and engagement

**P0**

- [ ] **Testimonials:**
  - table `testimonials(id, name, location, quote, rating 1–5, photo_url null, active, sort_order)`;
  - admin CRUD under Content;
  - public `GET /testimonials` (active only, sorted);
  - the storefront home renders the existing `Testimonials` section only when at least one is active (no hard-coded text);
  - permission `content.write`.
- [ ] **Newsletter:**
  - table `newsletter_subscribers(email unique, source, consent_at, unsubscribed_at, unsubscribe_token)`;
  - `POST /newsletter` (rate-limited 5/hour per IP, idempotent, gives the same answer whether or not the email already exists);
  - `GET /newsletter/unsubscribe?token=`;
  - the footer form replaces "Newsletter coming soon";
  - admin list with CSV export (permission `newsletter.read`: super_admin, marketing).
- [ ] **WhatsApp click-to-chat:**
  - app setting `support.whatsapp_number` (editable by admin in settings or content);
  - the storefront shows a floating button only when it is set, linking `https://wa.me/<number>?text=<prefilled>`;
  - the product page prefills the product name.
- [ ] **Web reschedule:** a "Reschedule" action on upcoming appointments in the profile, using the existing API (`appointments.controller.ts` reschedule and `client.ts`), with the slot picker reused from booking.

## E. Messaging

**P0**

- [ ] **Templates:**
  - table `notification_templates(key, channel: email|sms|push, subject null, body, updated_at, updated_by)`;
  - the migration seeds each row from the text now hard-coded in `notifications/`, so behaviour is unchanged;
  - the services read the template (60 s cache) and fall back to the built-in text when it is missing;
  - variables use `{{name}}`, with an allowed list per key;
  - rendering escapes HTML for email.
- [ ] Admin page `/notifications/templates`:
  - list, edit, and preview with sample data;
  - save is refused if the body uses a variable not in that key's list, or an SMS is over 459 characters (3 segments);
  - permission `notifications.templates` goes to super_admin and marketing.
- [ ] **Push broadcast:**
  - admin page `/notifications/broadcast`;
  - title, body, optional deep link (`/products/<slug>`, `/offers`, …), audience: all app users or customers of a branch;
  - send now;
  - honours device `muted_categories` (category `offers`);
  - writes to `notification_log`;
  - rate-limited to 1 broadcast per 10 minutes;
  - with no FCM configured it returns 503 with a clear message;
  - permission `notifications.broadcast` goes to super_admin and marketing.

## F. Delivery zones and mobile gaps

**P0 — delivery**

- [ ] Table `delivery_zones(id, name, counties text[], fee_kes, free_from_kes null, same_day_available bool, same_day_fee_kes null, same_day_cutoff time null, active)`.
- [ ] Table `pickup_stations(id, zone_id, name, address, provider default 'Wells Fargo', lat, lng, active)`.
- [ ] Admin CRUD at `/settings/delivery`.
- [ ] Checkout lets the customer choose:
  - home delivery (the address county picks the zone);
  - pickup station (the station picks the zone);
  - branch pickup (unchanged, free).
- [ ] Same-day shows only when the zone allows it and the Nairobi time is before the cutoff; its fee is added.
- [ ] `delivery_fee_kes` gains the zone, station and same-day inputs. **With no active zones, the result equals today's flat fee exactly.** Change `place_order` only where it calls the fee function. Store the zone, station and same-day choice on the order.
- [ ] Order detail (web, admin, mobile) shows the pickup station or same-day choice.

**P0 — mobile** (`apps/mobile`)

- [ ] FAQ entry in `legal_links.dart`.
- [ ] Receipt screen for `/orders/<id>/receipt` (same data as web receipt; share as PDF if simple, otherwise a printable view).
- [ ] WhatsApp button (from `GET` settings) on the product and contact screens, shown only when the number is set.
- [ ] In-app PDF viewer for prescriptions.
- [ ] Android "open settings" on the camera-permission denied screen (`permission_handler`).
- [ ] Remove stale TODOs in `add_to_cart.dart` and `add_to_cart_button.dart`.
- [ ] Mobile checkout supports pickup station and same-day, as on web.

## Success metrics

- **Leading:**
  - 0 placeholder strings in the storefront and app (grep check in CI);
  - the first product import completes with no manual SQL;
  - CSV exports used by at least two roles in the first week.
- **Lagging:**
  - fewer "where is my order" contacts;
  - the owner reviews branch P&L monthly from the admin panel;
  - more than 50 newsletter sign-ups in the first month.

## Open questions (non-blocking: build with defaults)

| Question                                                                  | Who                | Default until answered                |
| ------------------------------------------------------------------------- | ------------------ | ------------------------------------- |
| WhatsApp support number                                                   | Owner              | Button hidden                         |
| Delivery zones, fees, counties, Wells Fargo station list, same-day cutoff | Owner              | No zones, so the flat fee applies     |
| Real testimonials (with permission to publish)                            | Owner              | Section hidden                        |
| Branch capex and monthly opex figures                                     | Owner / accountant | Report shows zeros and "no cost data" |
| Newsletter sending provider (Resend audiences or other)                   | Owner              | Collect only                          |
