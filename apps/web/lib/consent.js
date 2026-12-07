/**
 * Cookie consent state (wave 4). Browser-only helpers.
 *
 * Essential cookies (sign-in session, cart) need no consent and are always on.
 * Analytics (GA4, only when NEXT_PUBLIC_GA_ID is set) loads only after the
 * visitor opts in. The choice is stored in a first-party cookie for 6 months
 * (180 days), after which the banner asks again.
 */

export const CONSENT_COOKIE = 'optex_cookie_consent';
export const CONSENT_MAX_AGE_SECONDS = 180 * 24 * 60 * 60;
/** Fired on `window` when the choice changes or the settings are reopened. */
export const CONSENT_EVENT = 'optex:consent';
export const OPEN_SETTINGS_EVENT = 'optex:cookie-settings';

/** 'analytics' | 'essential' | null (not chosen yet). */
export function readConsent() {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${CONSENT_COOKIE}=([^;]*)`));
  const value = match ? decodeURIComponent(match[1]) : null;
  return value === 'analytics' || value === 'essential' ? value : null;
}

export function writeConsent(value) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${CONSENT_COOKIE}=${value}; Max-Age=${CONSENT_MAX_AGE_SECONDS}; Path=/; SameSite=Lax${secure}`;
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: value }));
}

/** Reopens the banner (footer "Cookie settings"). */
export function openCookieSettings() {
  window.dispatchEvent(new Event(OPEN_SETTINGS_EVENT));
}

/**
 * Best-effort removal of GA cookies after consent is withdrawn. GA sets them on
 * the current host and its parent domain, so both are cleared.
 */
export function clearAnalyticsCookies() {
  const names = document.cookie
    .split('; ')
    .map((c) => c.split('=')[0])
    .filter((n) => n === '_ga' || n.startsWith('_ga_') || n === '_gid');
  const host = window.location.hostname;
  const parent = host.split('.').slice(-2).join('.');
  for (const name of names) {
    for (const domain of ['', `; Domain=${host}`, `; Domain=.${parent}`]) {
      document.cookie = `${name}=; Max-Age=0; Path=/${domain}`;
    }
  }
}
