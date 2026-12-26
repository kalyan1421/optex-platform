/** Shown when the shop's own list cannot be read (see nav-categories-server.js). */
export const DEFAULT_NAV_CATEGORIES = [
  { slug: 'eyeglasses', name: 'Eyeglasses' },
  { slug: 'sunglasses', name: 'Sunglasses' },
  { slug: 'kids', name: 'Kids' },
  { slug: 'computer-glasses', name: 'Computer Glasses' },
];

/** Menu wording where the category's own name is too short on its own. */
const LABELS = { kids: 'Kids Eyewear' };

/**
 * @param {{ slug: string, name: string }[] | null | undefined} categories
 * @returns {{ slug: string, name: string }[]}
 */
export function navCategories(categories) {
  const list = categories?.length ? categories : DEFAULT_NAV_CATEGORIES;
  return list.map((c) => ({ slug: c.slug, name: LABELS[c.slug] ?? c.name }));
}
