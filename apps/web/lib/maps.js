// ── Fallback centre of Nairobi ────────────────────────────────────────────────
export const NAIROBI_LAT = -1.2921;
export const NAIROBI_LNG = 36.8219;

/** Kenya-wide view, for when branches with coordinates span the country. */
export const KENYA_CENTER = [0.0236, 37.9062];

// ── Build the Google Maps embed URL ─────────────────────────────────────────
// Still used by the contact page's embedded map.
export function buildMapUrl(branch) {
  if (branch?.lat && branch?.lng) {
    return `https://maps.google.com/maps?q=${branch.lat},${branch.lng}&z=15&output=embed`;
  }
  if (branch?.address) {
    return `https://maps.google.com/maps?q=${encodeURIComponent(branch.address)}&output=embed`;
  }
  return `https://maps.google.com/maps?q=${NAIROBI_LAT},${NAIROBI_LNG}&z=13&output=embed`;
}

/** True when the branch can be placed on a map. 0 is a valid coordinate. */
export function hasCoordinates(branch) {
  return (
    branch?.lat !== null &&
    branch?.lat !== undefined &&
    branch?.lng !== null &&
    branch?.lng !== undefined &&
    Number.isFinite(Number(branch.lat)) &&
    Number.isFinite(Number(branch.lng))
  );
}

function searchQuery(branch) {
  return [`Optex Opticians ${branch?.name ?? ''}`.trim(), branch?.address, branch?.town, 'Kenya']
    .filter(Boolean)
    .join(', ');
}

/**
 * "Get directions" target.
 *
 * Coordinates → Google Maps directions to the exact point. Otherwise the
 * client-supplied share link (`maps_url`, migration 0076), which already points
 * at the right pin. Last resort: a Google Maps search for name + address.
 */
export function directionsUrl(branch) {
  if (hasCoordinates(branch)) {
    return `https://www.google.com/maps/dir/?api=1&destination=${branch.lat},${branch.lng}`;
  }
  if (branch?.maps_url) return branch.maps_url;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(searchQuery(branch))}`;
}

/** OpenStreetMap directions — only meaningful with coordinates. */
export function osmDirectionsUrl(branch) {
  if (!hasCoordinates(branch)) return null;
  return `https://www.openstreetmap.org/directions?to=${branch.lat}%2C${branch.lng}`;
}

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_LABELS = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};

/** "09:00" → "9:00". One clock everywhere: the booking cards used 24-hour
 * times and the branch locator "9am – 6pm" (phone audit R9). */
function toClock(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm ?? ''));
  if (!m) return String(hhmm ?? '');
  return `${Number(m[1])}:${m[2]}`;
}

/**
 * Compresses the `branches.hours` jsonb ({ mon: ["09:00","18:00"], …, sun: null })
 * into display rows, grouping consecutive days with identical hours:
 * [{ label: 'Mon–Sat', value: '9:00–18:00' }, { label: 'Sun', value: 'Closed' }].
 */
export function formatHours(hours) {
  if (!hours || typeof hours !== 'object') return [];
  const known = DAY_KEYS.filter((d) => d in hours);
  if (known.length === 0) return [];
  const value = (d) => {
    const v = hours[d];
    return Array.isArray(v) && v.length >= 2 ? `${toClock(v[0])}–${toClock(v[1])}` : 'Closed';
  };
  const rows = [];
  for (const d of DAY_KEYS) {
    const v = value(d);
    const last = rows[rows.length - 1];
    if (last && last.value === v) {
      last.to = d;
    } else {
      rows.push({ from: d, to: d, value: v });
    }
  }
  return rows.map((r) => ({
    label: r.from === r.to ? DAY_LABELS[r.from] : `${DAY_LABELS[r.from]}–${DAY_LABELS[r.to]}`,
    value: r.value,
  }));
}

/**
 * The week on one line for a branch card: "Mon–Sat 9:00–18:00 · Sun
 * 10:00–16:00". Every day is covered, Sunday included (a line that stopped at
 * Saturday read as closed on Sundays). A week with more than three different
 * patterns is summarised as a count instead of a long list.
 */
export function formatHoursLine(hours) {
  const rows = formatHours(hours);
  if (rows.length === 0 || rows.every((r) => r.value === 'Closed')) return null;
  if (rows.length <= 3) return rows.map((r) => `${r.label} ${r.value}`).join(' · ');
  const open = DAY_KEYS.filter((d) => Array.isArray(hours?.[d]) && hours[d].length >= 2).length;
  return `Open ${open} ${open === 1 ? 'day' : 'days'} a week`;
}

/** Today's weekday key ("mon" … "sun") in Kenya, whatever the visitor's clock says. */
export function nairobiDayKey(now = new Date()) {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'Africa/Nairobi' })
    .format(now)
    .slice(0, 3)
    .toLowerCase();
}

/** "Open today 9:00–18:00" / "Closed today", or null when hours are not listed. */
export function todayHoursLine(hours, now = new Date()) {
  if (!hours || typeof hours !== 'object') return null;
  const v = hours[nairobiDayKey(now)];
  if (Array.isArray(v) && v.length >= 2) return `Open today ${toClock(v[0])}–${toClock(v[1])}`;
  return 'Closed today';
}

/** Straight-line distance in km between a point and a branch with coordinates. */
export function distanceKm(from, branch) {
  if (!from || !hasCoordinates(branch)) return Infinity;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(Number(branch.lat) - from.lat);
  const dLng = rad(Number(branch.lng) - from.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(from.lat)) * Math.cos(rad(Number(branch.lat))) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Branches whose name, town or address contains the search text. */
export function filterBranches(branches, query) {
  const term = String(query ?? '')
    .trim()
    .toLowerCase();
  if (!term) return branches;
  return branches.filter((b) =>
    [b.name, b.town, b.address].some((v) => v && String(v).toLowerCase().includes(term)),
  );
}

/** Nearest first when a position is known (branches without coordinates last). */
export function sortByDistance(branches, position) {
  if (!position) return branches;
  return [...branches].sort((a, b) => distanceKm(position, a) - distanceKm(position, b));
}

/** "3.2 km away" / "120 km away", or null without a position or coordinates. */
export function distanceLabel(position, branch) {
  const km = distanceKm(position, branch);
  if (!Number.isFinite(km)) return null;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km away`;
}
