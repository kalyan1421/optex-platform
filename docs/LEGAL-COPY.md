# Legal pages: register and owner checklist

**Purpose.** This is a register of every legal and policy page on the storefront. For each
page it lists the facts the page relies on and the facts **the owner must confirm** before
it can be called final. It isn't the page copy. The web agent writes and maintains the
pages in `apps/web/app/<path>/page.jsx`. The mobile app doesn't duplicate these pages. It
links out to them (SPEC-11 §3), and both app stores link to `/privacy` and
`/account-deletion`.

Compiled 2026-12-07 from the current page source. Base URL for store listings:
`https://optex-staging.vercel.app` (swap for the custom domain once it resolves).

> **One thing blocks all of these.** The storefront's Vercel deployment has Deployment
> Protection on, so anonymous visitors (including App Store and Play reviewers) get a
> login wall. Every page below has to load publicly before either store will accept the
> listing.

---

## Register

| Page | Path | Status | Relies on (as written today) | Owner must confirm |
|---|---|---|---|---|
| Privacy Policy | `/privacy` | Exists; "Last updated: June 2026 · Effective 1 July 2026" | Kenya DPA 2019 + Data Protection (General) Regulations 2021; data collected: name, **date of birth**, email, phone, delivery address, purchase history, payment method, prescriptions and clinical notes (sensitive data), IP/device/cookies; prescriptions in a private Supabase bucket, "**EU region**"; TLS 1.2+, "**AES-256 at rest**"; "**registered as a Data Controller with the ODPC**"; DPO email `dpo@optexopticians.co.ke`; address "Nairobi CBD"; 21-day response to rights requests; analytics cookies "with your consent" | See §1 |
| Terms of Service | `/terms` | Exists; June 2026 | Operated by "Optex Opticians" in Kenya; 18+ or under guardian supervision; prices in KES; contract formed on confirmation; M-Pesa + Pesapal, **no cash on delivery**; unpaid orders may be cancelled; prescription accuracy is the customer's responsibility (recommend < 12 months old); Kenyan law and courts; contact `optexopticals@gmail.com`, `+254 700 897 007`, "Nairobi CBD" | See §2 |
| Returns Policy | `/returns` | Exists; June 2026 | "No general refunds or change-of-mind returns"; remedy for damaged/wrong/defective items; custom prescription lenses non-returnable unless defective; **"Frame-only returns … follow the standard 14-day policy"**; in-store return at any branch; `returns@optexopticians.co.ke` | See §3 |
| Delivery Policy | `/delivery` | Exists; June 2026 | KES 300 flat, Nairobi 1–2 business days, elsewhere 2–4; SMS on dispatch with courier name; in-house riders in Nairobi; "courier partners … across all **47 counties**"; prescription orders +1–2 days; two failed attempts → returned to nearest branch; `+254 700 897 007` | See §4 |
| Warranty Policy | `/warranty` | Exists; June 2026 | Frames **1 year**; prescription lenses **6 months**; sunglasses 1 year frame / 6 months coatings; exclusions (accidental damage, loss, wear, third-party repairs); claims in-branch with receipt, assessed within **3 business days**; repair or replacement at Optex's discretion | See §5 |
| Account deletion | `/account-deletion` | **New**, being written by the web agent (contract C1) | In-app deletion (`POST /api/me/delete`) and a web route to start it; deletes profile, addresses, cart, wishlist, device tokens, notifications, prescriptions and eye records not tied to an order, and the login; **keeps orders, order items and payments, anonymised, for tax records**; refused while an order is still open | See §6 |
| FAQ | `/faq` | **New**, being written by the web agent | Should only restate facts from the pages above (payment methods, delivery fees/times, returns, warranty, booking an eye test, uploading a prescription, deleting an account) and link to them, so there is one source per fact | See §7 |

Also linked in the footer but not legal policy: `/about` (see §8), `/contact`.

---

## Owner confirmation checklist

### Applies to every page
- [ ] **Registered company name** exactly as on the certificate of incorporation or business
      registration (pages currently say only "Optex Opticians")
- [ ] **Registered business address**. The Contact page says *"Krishna Park, next to
      Doctor's Park, 3rd Parklands, Nairobi"*; Terms and Privacy say *"Nairobi CBD"*. Pick one.
- [ ] **KRA PIN**: whether to display it (on Terms, receipts and invoices) and its value
- [ ] **One public support email**. Three are used today (`optexopticals@gmail.com`,
      `returns@optexopticians.co.ke`, `dpo@optexopticians.co.ke`), and `optexopticians.co.ke`
      doesn't resolve, so the two `.co.ke` addresses may not receive mail
- [ ] Support phone `+254 700 897 007` is correct and staffed
- [ ] "Last updated" / "Effective" dates refreshed when the final text is approved

### §1 Privacy (`/privacy`)
- [ ] **ODPC registration**. Is Optex actually registered as a Data Controller (and Data
      Processor if relevant) with the Office of the Data Protection Commissioner? The page
      says it is. Provide the registration number or remove the claim.
- [ ] **Data Protection Officer**: name or role, and a working email
- [ ] **Hosting region**: the page says Supabase "EU region". Confirm the Supabase project
      region (and Render's). Hosting outside Kenya is a cross-border transfer under DPA 2019
      s.48–50, and the page should say so and name the safeguard.
- [ ] "AES-256 at rest" and "TLS 1.2+": confirm with engineering, or soften to "encrypted
      in transit and at rest"
- [ ] **Date of birth** is listed as collected. Nothing in the app or storefront collects a
      date of birth (the eye-care form asks for **age** and **gender**). Change it to
      "age and gender (optional, eye-care form)" or confirm where DOB is collected.
- [ ] The page must name the data the **mobile app** adds: prescription photos (camera or
      gallery), push notification tokens (Firebase Cloud Messaging), crash reports
      (Firebase Crashlytics), and approximate location **used only on the device** to sort
      branches. Also health-history conditions from the eye-care form.
- [ ] Name the **processors**: Supabase (database, auth, file storage), Render (API),
      Vercel (website), Google Firebase (push, app configuration, crash reports),
      Safaricom M-Pesa and Pesapal (payments), Africa's Talking (SMS), Resend (email)
- [ ] If Google / Apple sign-in goes live: say what is received (name, email; Apple
      may supply a relay email)
- [ ] **Retention periods**: how long orders and payments are kept for tax (KRA generally
      expects 5 years; confirm with the accountant), and how long prescriptions are kept
- [ ] Analytics cookies "with your consent": there is no cookie banner today. Either add
      one or say that only essential cookies are used.
- [ ] Link to `/account-deletion` from the "Deletion" right

### §2 Terms (`/terms`)
- [ ] Registered name, address and contact email (see "Applies to every page")
- [ ] Minimum age 18 (or under guardian supervision) is the intended policy
- [ ] Cash on delivery is definitely withdrawn (the code agrees: the API refuses `cod`)
- [ ] Unpaid-order expiry: orders not paid within **60 minutes** (default
      `ORDER_PAYMENT_TTL_MINUTES`, contract C5) are cancelled automatically. Confirm the
      period and state it here instead of "a reasonable time".

### §3 Returns (`/returns`)
- [ ] **Contradiction to resolve.** The page opens with "no general refunds or
      change-of-mind returns" but later says "frame-only returns … follow the standard
      14-day policy", and no 14-day policy is described anywhere. Decide: is there a
      14-day frame-only return window, and on what conditions?
- [ ] How refunds are paid when a remedy is a refund (M-Pesa reversal? Pesapal refund?)
      and how long it takes
- [ ] Re-glazing at "a discounted rate" when a prescription changes: keep or remove
- [ ] Returns email address works

### §4 Delivery (`/delivery`)
- [ ] KES 300 flat fee everywhere is still correct (the checkout total comes from the
      server, so the page must match the server setting)
- [ ] Delivery times (Nairobi 1–2, elsewhere 2–4 business days, +1–2 for prescription lenses)
- [ ] "Courier partners operating across all 47 counties": confirm coverage, or say
      "most locations in Kenya"
- [ ] In-house dispatch riders in Nairobi: still true?
- [ ] Branch pickup (offered in checkout) should be described here, along with when an
      order is ready to collect

### §5 Warranty (`/warranty`)
- [ ] **Warranty terms**: frames 1 year, prescription lenses 6 months, sunglasses
      1 year / 6 months coatings. Confirm each.
- [ ] Claim turnaround "within 3 business days"
- [ ] The page closes with "Nairobi branches". Confirm whether claims can be made at every
      branch, including any outside Nairobi.

### §6 Account deletion (`/account-deletion`), new
- [ ] Retention rationale for orders and payments (tax records) and the retention period
- [ ] Whether a customer who can't sign in (lost access to their email) can ask for
      deletion by email, and to which address (DPO)
- [ ] Response time for an emailed request (DPA 2019 gives 21 days; match the Privacy page)
- [ ] The page needs a public URL with no login wall (Google Play requires it)

### §7 FAQ (`/faq`), new
- [ ] Every answer matches the policy pages above after the owner has confirmed them.
      Re-check the FAQ whenever a policy page changes.
- [ ] No claims about Virtual Try-On, store counts, customer numbers or awards

### §8 About (`/about`), not a legal page but a liability
- [ ] The page states **"Founded 2009", "50K+ happy customers", "50K+ eyes examined",
      "12 stores countrywide" and "4.8/5 customer rating"**. None of these is
      substantiated anywhere in the repo, and the branch table drives the locator. Confirm each
      figure with evidence or remove it (Kenya's Consumer Protection Act 2012 prohibits false
      or misleading representations). The store listings deliberately don't use them.
