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

function to12h(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? ''));
  if (!m) return String(hhmm ?? '');
  const h = Number(m[1]);
  const suffix = h >= 12 ? 'pm' : 'am';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m[2] === '00' ? `${h12}${suffix}` : `${h12}:${m[2]}${suffix}`;
}

/**
 * Compresses the `branches.hours` jsonb ({ mon: ["09:00","18:00"], …, sun: null })
 * into display rows, grouping consecutive days with identical hours:
 * [{ label: 'Mon–Sat', value: '9am – 6pm' }, { label: 'Sun', value: 'Closed' }].
 */
export function formatHours(hours) {
  if (!hours || typeof hours !== 'object') return [];
  const known = DAY_KEYS.filter((d) => d in hours);
  if (known.length === 0) return [];
  const value = (d) => {
    const v = hours[d];
    return Array.isArray(v) && v.length >= 2 ? `${to12h(v[0])} – ${to12h(v[1])}` : 'Closed';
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
