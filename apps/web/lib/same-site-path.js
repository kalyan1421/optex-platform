/**
 * Addresses taken from the query string (`?redirect=`, `?from=`).
 *
 * Anybody can write such a link, so it is only followed when it stays on this
 * site. Always go through `sameSitePath`: the check on the login page used to
 * be its own copy, and the addresses page had none at all, so a crafted link
 * could send a customer to another site after saving.
 */

const HERE = 'https://optex.invalid';

/**
 * The path in [value] when it leads to a page of this site, else [fallback].
 *
 * The URL parser decides, because the browser follows its reading and not the
 * text: it takes "\" for "/", and drops tabs and line breaks, so "/\evil.com"
 * and "/<tab>/evil.com" both open evil.com.
 *
 * @template T
 * @param {string | null | undefined} value
 * @param {T} fallback
 * @returns {string | T}
 */
export function sameSitePath(value, fallback) {
  if (typeof value !== 'string' || !value.startsWith('/')) return fallback;
  let url;
  try {
    url = new URL(value, HERE);
  } catch {
    return fallback;
  }
  // "/.//evil.com" is on this site as written, and "//evil.com" once tidied.
  if (url.origin !== HERE || url.pathname.startsWith('//')) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The address of `/login` (or `/signup`) that comes back to [path] afterwards. */
export function signInPath(path, page = '/login') {
  const back = sameSitePath(path, null);
  return back ? `${page}?redirect=${encodeURIComponent(back)}` : page;
}
