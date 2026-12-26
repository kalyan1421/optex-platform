/** How long Supabase may take before a page goes on without its answer. */
const WAIT_MS = 5000;

/** [promise]'s answer, or null when it fails or takes longer than [ms]. */
async function within(ms, promise) {
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([promise.catch(() => null), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * True when Supabase itself said no, false when it was down, too slow or
 * rate-limited. "Could not say" must never be read as "no".
 */
function isRefusal(error) {
  const status = error?.status;
  return status >= 400 && status < 500 && status !== 429;
}

/**
 * Signs out on this device, whatever the network does.
 *
 * `auth.signOut()` tells the server first and keeps the session when the server
 * cannot be reached: "Sign out" then did nothing and said nothing, which on a
 * shared phone leaves the next person inside the account.
 */
export async function signOutHere(supabase) {
  const result = await within(WAIT_MS, supabase.auth.signOut());
  // Not in the library's public API, but the only way to drop a session it
  // could not revoke. It also tells this page and other tabs (SIGNED_OUT).
  if (!result || result.error) await supabase.auth._removeSession();
}

/**
 * Whether the visitor is signed in: true, false, or null when Supabase could
 * not say. Reading null as "signed out" sent signed-in customers to the login
 * page in the middle of checkout.
 *
 * @returns {Promise<boolean | null>}
 */
export async function checkSignedIn(supabase) {
  const result = await within(WAIT_MS, supabase.auth.getUser());
  if (result?.data.user) return true;
  // No session at all is a 400 here, a refused or ended one a 401 or 403.
  return isRefusal(result?.error) ? false : null;
}

/**
 * Opens the session a password-reset link carries.
 *
 * The browser client only accepts "pkce" links (`?code=`), and the API asks for
 * the email without a pkce code, so the link carries the session itself:
 * `#access_token=…&refresh_token=…&type=recovery`. The client ignores that, so
 * it is read here.
 *
 * @param {string} hash `window.location.hash`
 * @returns {Promise<'ready' | 'refused' | 'missing' | 'unknown'>} `missing`: no
 *   link and nobody signed in. `unknown`: Supabase could not say, try again.
 */
export async function openResetLink(supabase, hash) {
  const link = new URLSearchParams(hash.replace(/^#/, ''));
  if (link.has('error') || link.has('error_code')) return 'refused';

  const accessToken = link.get('access_token');
  const refreshToken = link.get('refresh_token');
  if (accessToken || refreshToken) {
    const result = await within(
      3 * WAIT_MS,
      supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken }),
    );
    if (result?.data.session) return 'ready';
    return isRefusal(result?.error) ? 'refused' : 'unknown';
  }

  // No link: a signed-in customer may set a new password here too.
  const result = await within(3 * WAIT_MS, supabase.auth.getSession());
  if (result?.data.session) return 'ready';
  return result && (!result.error || isRefusal(result.error)) ? 'missing' : 'unknown';
}
