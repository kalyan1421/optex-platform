/**
 * Stops a Cloudflare build when the API cannot list products.
 *
 * That build saves the public pages as files, and a page whose API call fails
 * renders its empty state. Without this check a sleeping API would publish an
 * empty shop. Waits up to three minutes, because a free API server needs about a
 * minute to wake.
 */
const base = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL;
if (!base) {
  console.error('[require-api] NEXT_PUBLIC_API_URL is not set.');
  process.exit(1);
}
const url = `${base.replace(/\/+$/, '').replace(/\/api$/, '')}/api/products?limit=1`;
const deadline = Date.now() + 3 * 60_000;
let last = '';
while (Date.now() < deadline) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(70_000) });
    const body = await res.text();
    if (res.ok && JSON.parse(body).items?.length > 0) {
      console.log(`[require-api] ready: ${url}`);
      process.exit(0);
    }
    last = `${res.status} ${body.slice(0, 300)}`;
  } catch (err) {
    last = String(err?.cause?.message ?? err?.message ?? err);
  }
  await new Promise((r) => setTimeout(r, 5_000));
}
console.error(
  `[require-api] The API did not list any product, so nothing was built.\n  ${url}\n  ${last}`,
);
process.exit(1);
