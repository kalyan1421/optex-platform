import BranchLocatorView from '@/components/branches/BranchLocatorView';
import { publicApi, readForStaticPage } from '@/lib/api-server';
import { serializeJsonLd } from '@/lib/json-ld';

/**
 * Branch locator — Server Component (audit F-13 and F-18).
 *
 * BEFORE: a Client Component that fetched branches in a `useEffect`, straight
 * from PostgREST with the anon key. Two problems in one page. It bypassed the
 * API — the last customer-facing read still doing so — and, worse, it meant
 * the branch list did not exist in the HTML. For a local optician, "opticians
 * near me" is the query that matters most, and the page answering it served
 * crawlers an empty shell.
 *
 * NOW: branches are fetched on the server through the API and rendered into the
 * markup, with `LocalBusiness` JSON-LD per branch so search engines can read
 * addresses, phone numbers and coordinates directly. Only the map interaction
 * stays on the client.
 *
 * Revalidated hourly: branch details change a few times a year, and an hour is
 * short enough that an address correction in the admin panel appears the same
 * morning.
 */
export const revalidate = 3600;

/**
 * Null when the read failed. This page is stored for an hour, and on Cloudflare
 * until the next build, so "no branches" must not be what a failure becomes:
 * with null the browser asks for the list itself.
 */
async function loadBranches() {
  return readForStaticPage(
    'branch-locator',
    () => publicApi({ revalidate, tags: ['branches'] }).branches.list(),
    null,
  );
}

/**
 * One `LocalBusiness` entry per branch. This is the structured data that puts
 * opening hours and a map pin into a search result, and it is only possible
 * because the data is now resolved on the server.
 */
function buildJsonLd(branches) {
  return {
    '@context': 'https://schema.org',
    '@graph': branches.map((b) => ({
      '@type': ['Optician', 'LocalBusiness'],
      name: `Optex Opticians — ${b.name}`,
      address: {
        '@type': 'PostalAddress',
        streetAddress: b.address,
        addressLocality: b.town ?? undefined,
        addressCountry: 'KE',
      },
      hasMap: b.maps_url ?? undefined,
      telephone: b.phone ?? undefined,
      geo:
        b.lat != null && b.lng != null
          ? { '@type': 'GeoCoordinates', latitude: b.lat, longitude: b.lng }
          : undefined,
      parentOrganization: { '@type': 'Organization', name: 'Optex Opticians' },
    })),
  };
}

export default async function BranchLocatorPage() {
  const branches = await loadBranches();

  return (
    <>
      {branches?.length > 0 ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildJsonLd(branches)) }}
        />
      ) : null}
      <BranchLocatorView branches={branches} />
    </>
  );
}
