/** The longest search the API accepts (`GET /products/search`). */
export const MAX_SEARCH_CHARS = 120;

/** The search in a page's `?q=`, which is a list when the address repeats it. */
export function searchQuery(q) {
  return String((Array.isArray(q) ? q[0] : q) ?? '')
    .trim()
    .slice(0, MAX_SEARCH_CHARS)
    .trim();
}
