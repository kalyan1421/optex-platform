/**
 * The business details every page quotes — one copy, taken from /contact, so
 * the footer, legal pages and JSON-LD cannot drift apart.
 */
export const BUSINESS = {
  name: 'Optex Opticians',
  email: 'optexopticals@gmail.com',
  phone: '+254 700 897 007',
  phoneHref: 'tel:+254700897007',
  phoneSecondary: '+254 704 520 201',
  phoneSecondaryHref: 'tel:+254704520201',
  address: "Krishna Park, next to Doctor's Park, 3rd Parklands, Nairobi, Kenya",
};

/** The branch at `BUSINESS.address`, out of the API's branch list. */
export function mainBranch(branches) {
  return branches.find((branch) => branch.slug === 'krishna-park');
}
