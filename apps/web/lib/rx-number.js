/** What each box of the prescription card may look like. */
const PATTERNS = {
  sph: /^[+-]?(\d{1,2}(\.\d{1,2})?|\.\d{1,2})$/,
  cyl: /^[+-]?(\d{1,2}(\.\d{1,2})?|\.\d{1,2})$/,
  add: /^[+-]?(\d{1,2}(\.\d{1,2})?|\.\d{1,2})$/,
  axis: /^(\d{1,2}|1[0-7]\d|180)$/,
  pd: /^\d{1,3}(\.\d)?$/,
};

/** The API's limits (`CreateEyeRecordDto`). */
const LIMITS = {
  sph: [-30, 30],
  cyl: [-12, 12],
  add: [0, 5],
  axis: [0, 180],
  pd: [20, 80],
};

/**
 * Reads a prescription value the way opticians write it: "-1,25", "−1.25",
 * "+0.50 DS", "Plano", "90°".
 *
 * @returns {number | undefined | null} undefined for an empty box, null when it
 *   cannot be read or no lens is that strong. The form used to drop an unreadable value without a word,
 *   so the optometrist got a record with a gap nobody knew about.
 */
export function readRxNumber(column, text) {
  let value = String(text ?? '')
    .replace(/\s/g, '')
    .replace(',', '.')
    .replace(/^[−–]/, '-');
  if (!value) return undefined;
  if (column === 'axis') value = value.replace(/°$/, '');
  if (column === 'pd') value = value.replace(/mm$/i, '');
  if (column === 'sph' || column === 'cyl' || column === 'add') {
    if (column === 'sph' && /^(plano|pl)$/i.test(value)) return 0;
    value = value.replace(/ds?$/i, '');
  }
  if (!PATTERNS[column].test(value)) return null;
  const number = Number(value);
  const [min, max] = LIMITS[column];
  return number >= min && number <= max ? number : null;
}
