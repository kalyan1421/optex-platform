import { publicApi } from '@/lib/api-server';

/**
 * The categories the menu and footer link to: the ones with frames in them,
 * in staff order. The menu used to be a fixed list, so "Reading Glasses"
 * opened an empty shelf and a category staff added never appeared.
 *
 * Null when the API cannot be reached; the links then fall back to
 * `DEFAULT_NAV_CATEGORIES`, because a header without categories is worse than
 * one that may be out of date.
 *
 * @returns {Promise<{ slug: string, name: string }[] | null>}
 */
export async function loadNavCategories() {
  try {
    const rows = await publicApi({
      revalidate: 300,
      tags: ['catalogue'],
    }).catalog.listCategories({ inUse: true });
    const categories = (rows ?? [])
      .filter((c) => c?.slug && c?.name)
      .map((c) => ({ slug: c.slug, name: c.name }));
    return categories.length > 0 ? categories : null;
  } catch {
    return null;
  }
}
