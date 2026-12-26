const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  ...['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
  ...['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
];

/**
 * A `YYYY-MM-DD` local date the way a customer reads it: `Tue 29 Dec 2026`.
 * For SMS, email and push texts. Anything else comes back unchanged. The date
 * is a calendar day with no time in it, so no time zone may shift it.
 */
export function readableDate(date: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const day = new Date(`${date}T00:00:00Z`);
  if (!parts || Number.isNaN(day.getTime())) return date;
  return `${DAYS[day.getUTCDay()]} ${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]} ${parts[1]}`;
}
