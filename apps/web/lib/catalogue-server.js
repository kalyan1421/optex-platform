import { publicApi } from '@/lib/api-server';

/** The API caps `limit` at 100, so the catalogue is read page by page. */
const PAGE_LIMIT = 100;
/** Hard stop so a misbehaving `total` cannot loop forever (5,000 products). */
const MAX_PAGES = 50;

/** Every product in the catalogue. `api` comes from `publicApi`. */
export async function listAllProducts(api) {
  const all = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await api.catalog.listProducts({ limit: PAGE_LIMIT, page });
    const items = res?.items ?? [];
    all.push(...items);
    const total = Number(res?.total ?? 0);
    if (items.length < PAGE_LIMIT || (total > 0 && all.length >= total)) break;
  }
  return all;
}

/**
 * Route params for pages built ahead of time. An API outage builds none of them
 * and they are rendered on first visit instead, so it cannot fail a build. (The
 * Cloudflare build, which needs them all, checks the API first: require-api.mjs.)
 */
async function slugs(kind, load) {
  try {
    const rows = await load(publicApi({ revalidate: 3600, tags: ['catalogue'] }));
    return rows.map(({ slug }) => ({ slug }));
  } catch (err) {
    console.error(`[build] could not list ${kind}, building none ahead of time:`, err);
    return [];
  }
}

export const productParams = () => slugs('products', listAllProducts);

export const categoryParams = () =>
  slugs('categories', async (api) => (await api.catalog.listCategories()) ?? []);
