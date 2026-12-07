/**
 * The storefront's own public origin, with no trailing slash.
 *
 * Used by `metadataBase`, robots.txt, the sitemap and every JSON-LD block, so
 * they cannot disagree about the origin.
 *
 * Resolution order:
 *   1. `NEXT_PUBLIC_SITE_URL` — set this in Vercel (Production) to the live
 *      storefront URL. A preview deployment can set its own so its canonicals
 *      and sitemap point at itself rather than claiming to be production.
 *   2. Vercel's system variables (`VERCEL_PROJECT_PRODUCTION_URL`, exposed by
 *      Vercel at build and run time) — the project's production `*.vercel.app`
 *      or custom domain, so a deploy without (1) still points at a host that
 *      actually resolves.
 *   3. `https://optexopticians.co.ke` — the intended custom domain. It does NOT
 *      resolve today (see CLAUDE.md "Deployment"); it is only the last-resort
 *      fallback for builds outside Vercel with nothing configured.
 */
const FALLBACK_ORIGIN = 'https://optexopticians.co.ke';

export function siteUrl() {
  const vercelHost =
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL;
  const raw =
    process.env.NEXT_PUBLIC_SITE_URL || (vercelHost ? `https://${vercelHost}` : FALLBACK_ORIGIN);
  return raw.replace(/\/+$/, '');
}

/** Absolute URL for a site path, e.g. `absoluteUrl('/shop')`. */
export function absoluteUrl(path = '/') {
  return `${siteUrl()}${path.startsWith('/') ? path : `/${path}`}`;
}
