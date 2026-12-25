# Hosting on Cloudflare, free plans only

Status: **website, admin and API address deployed on 2026-12-24.** The API
server on Render and the live database were brought up to date the same day, with
test payments. Still to do: `API_GATEWAY_SECRET` (step 1 below), and a live test of
sign-in, checkout and booking. Vercel and Render still deploy from the same code.

Owner decision (2026-12-24): no paid Cloudflare plan, and Supabase stays on its
current plan.

| Part                     | Runs on                          | Address                                     |
| ------------------------ | -------------------------------- | ------------------------------------------- |
| Website (`apps/web`)     | Cloudflare Worker `optex-web`    | `https://optex-web.optexwork.workers.dev`   |
| Admin (`apps/admin`)     | Cloudflare Worker `optex-admin`  | `https://optex-admin.optexwork.workers.dev` |
| API address              | Cloudflare Worker `optex-api`    | `https://optex-api.optexwork.workers.dev`   |
| API server (`apps/api`)  | Render free server, as before    | `https://optex-api.onrender.com`            |
| Database, sign-in, files | Supabase free project, unchanged |                                             |

## Why the API stays on Render

A free Worker gets 10 ms of processing per request. The API needs about two
seconds just to start, and it also resizes photos, makes PDFs and runs scheduled
jobs. Cloudflare's own way to run it (Containers) needs a paid plan.

`optex-api` (`apps/api-cloudflare`) is a small free Worker in front of it:

- The website, admin and mobile app all use its address. If the server moves
  later, only `API_SERVER_URL` in `apps/api-cloudflare/cloudflare.config.ts`
  changes and the mobile app needs no rebuild.
- Every 10 minutes it calls the API, because Render's free server sleeps after 15
  minutes without a request.
- It tells the API each visitor's real address, proved by a shared secret
  (`API_GATEWAY_SECRET`). Until it is set on both sides, everyone shares one rate limit.

## Why public pages are files

Building a product page takes about 18 ms, over the 10 ms limit, so public pages
(home, shop, every product and category, try-on, legal) are made during the build.

**A price or product changed in the admin panel appears on the website after the
next build.** `.github/workflows/cloudflare-website.yml` rebuilds every three hours
and can be run by hand. Checkout and the mobile app always use the live price.

The build stops if the API is down (`apps/web/scripts/require-api.mjs`), so an
outage cannot publish an empty shop.

Images are served as they are, without resizing on request: that has a limit of
5,000 a month on the free plan, after which new images fail.

## Before updating the API server

1. Render: read the log of the last deploy. A new version that stops at start-up
   leaves the old one running with no other sign of it: every deploy from October
   to 2026-12-24 failed this way, because the M-Pesa and Pesapal keys are empty and
   `PAYMENTS_MODE` was not set. It must be the only free service in its workspace:
   running all month uses up to 744 of the 750 free hours.
2. A database backup, then the outstanding migrations (`migrate-hosted.sh`), then
   the API, then a website rebuild: public pages keep the old products until then.
3. Node 22.18 or later.

## Deploy, in this order

Check the account first. It must show the OPTEX account and no other:

```bash
npx cf auth whoami
```

**1. API server settings on Render.** Make one long random value for
`API_GATEWAY_SECRET` (32 characters or more), and set:

| Setting                                                           | Value                                               |
| ----------------------------------------------------------------- | --------------------------------------------------- |
| `API_GATEWAY_SECRET`                                              | the random value                                    |
| `CORS_ORIGINS`                                                    | website address, comma, admin address               |
| `WEB_APP_URL`                                                     | website address                                     |
| `SUPABASE_PUBLIC_URL`                                             | the Supabase project address                        |
| `PAYMENTS_MODE=mock` and `ALLOW_MOCK_PAYMENTS_IN_PRODUCTION=true` | test payments; remove both before the public launch |

Then open `/api/health/ready` on the Render address. It must say `ready`.

**2. API address.** Deploy it. The first time after step 1, put
`API_GATEWAY_SECRET=<the same value>` in a file outside the repository, add
`--secrets-file <that file>`, then delete the file.

```bash
cd apps/api-cloudflare && npx cf deploy
```

**3. Website, 4. Admin.** Deploy one at a time: two at once refresh the same login
and one fails with "Authentication error". Set `NEXT_PUBLIC_API_URL` (the `optex-api` address),
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`
and `NEXT_PUBLIC_STOREFRONT_URL` for the build. They are fixed at build time.

```bash
pnpm --filter @optex/web deploy:vinext
```

```bash
pnpm --filter @optex/admin deploy:vinext
```

**5. Supabase.** Add the new addresses to Auth → URL Configuration, or password
reset links go to the old site.

**6. Automatic refresh.** In the GitHub repository add the secrets
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, and the variables
`CLOUDFLARE_API_URL`, `CLOUDFLARE_SITE_URL` and `CLOUDFLARE_DEPLOY=true`. The
workflow runs only once it is on `main`.

**7. Mobile app.** Rebuild with the new API and website addresses
(`apps/mobile/scripts/build_release.sh`, `lib/core/env/app_env.dart`).

Staff two-step sign-in is ON for the admin unless `MFA_ENFORCEMENT_ENABLED=false`
and `ALLOW_MFA_OFF_IN_PRODUCTION=true` are set on both the API and the admin.

## Processing time per request

Measured on a Mac on 2026-12-24. Cloudflare's servers may be slower. The limit is
10 ms; Cloudflare allows occasional overruns and stops a Worker that is over it
consistently (visitors see Error 1102).

| Request                                    | Time     |
| ------------------------------------------ | -------- |
| API address                                | 2 ms     |
| Public website pages                       | 3–6 ms   |
| Search                                     | 6–10 ms  |
| Signed-in website pages                    | 7–9 ms   |
| Admin page, first visit / after that       | 8 / 4 ms |
| Product added since the last website build | 17–19 ms |

Measured on Cloudflare after the first deploy (2026-12-24, about 1,000 requests, none
stopped): API address 1 ms; admin sign-in page 3–11 ms; most website pages 3–11 ms. A new copy of an app
starting up takes 50–250 ms once. **Search takes 18–57 ms every time**, so it is the
page most likely to be stopped with Error 1102. Fix: load the results in the browser,
as try-on does with `?product=`.

Watch CPU time and errors for each Worker in the
Cloudflare dashboard. Search and signed-in pages are the ones to watch.

## Limits to know

- 100,000 Worker requests a day for the whole account. Images and scripts do not
  count; pages and API calls do.
- Render says not to use free servers for production. It can restart them at any
  time, and suspends them until next month when the free hours or bandwidth run out.
- The Supabase free project has no backups and pauses after a week without use
  (`keepalive.yml` prevents the pause).
- vinext is in beta. Test each upgrade with both browser suites.
- Sentry source maps are not uploaded by the vinext build.

## Run it locally

Start Supabase and the API with `docker compose up`, with the same
`API_GATEWAY_SECRET` in the API's environment and in `apps/api-cloudflare/.dev.vars`
(ignored by git), then:

```bash
cd apps/api-cloudflare && npx cf dev --port 8787
```

Build the sites with `NEXT_PUBLIC_API_URL=http://localhost:8787`, then use
`build:vinext` and `start:vinext` in each app. Run the website and admin browser
suites one after the other: each deletes all test accounts when it finishes, which
signs the other one out.
