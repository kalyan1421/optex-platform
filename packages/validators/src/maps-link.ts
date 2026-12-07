/**
 * Extracts coordinates from a pasted Google Maps link (wave 4, admin Branches).
 *
 * Pure and dependency-free so the admin form can run it client-side and the
 * API's jest suite can unit-test it.
 *
 * Recognised, in order of precision:
 *   1. `!3d<lat>!4d<lng>` — the place pin inside a `/maps/place/...` data blob.
 *      Preferred over `@lat,lng`, which is the camera centre, not the pin.
 *   2. `@<lat>,<lng>[,<zoom>z]` — the map view centre.
 *   3. `?q=<lat>,<lng>`, `?query=`, `?ll=`, `?destination=` — plain coordinate queries.
 *   4. A bare `lat, lng` pair (someone pastes coordinates instead of a link).
 *
 * Short links (`maps.app.goo.gl/...`, `goo.gl/maps/...`) carry no coordinates;
 * they need a redirect to resolve, which a browser cannot follow cross-origin,
 * so they return null and the admin is told to open the link and copy the full URL.
 */

export interface LatLng {
  lat: number;
  lng: number;
}

const NUM = '(-?\\d{1,3}(?:\\.\\d+)?)';

function valid(lat: number, lng: number): LatLng | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  // 0,0 is in the Gulf of Guinea; no branch is there and it usually means a
  // blank map view.
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

function pair(m: RegExpMatchArray | null): LatLng | null {
  return m ? valid(Number(m[1]), Number(m[2])) : null;
}

export function parseMapsCoordinates(input: string | null | undefined): LatLng | null {
  if (!input) return null;
  let text = input.trim();
  if (!text) return null;
  try {
    text = decodeURIComponent(text);
  } catch {
    // Malformed escapes: parse the raw text.
  }

  // 1. Place pin.
  const pin = pair(text.match(new RegExp(`!3d${NUM}!4d${NUM}`)));
  if (pin) return pin;

  // 2. Camera centre.
  const at = pair(text.match(new RegExp(`@${NUM},\\s*${NUM}`)));
  if (at) return at;

  // 3. Coordinate query parameters.
  const query = pair(
    text.match(new RegExp(`[?&](?:q|query|ll|destination|daddr)=${NUM},\\s*${NUM}(?:[&#]|$)`)),
  );
  if (query) return query;

  // 4. Bare "lat, lng".
  return pair(text.match(new RegExp(`^${NUM}\\s*,\\s*${NUM}$`)));
}

/** True for a short share link that has to be opened to reveal coordinates. */
export function isShortMapsLink(input: string | null | undefined): boolean {
  return /^(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test((input ?? '').trim());
}
