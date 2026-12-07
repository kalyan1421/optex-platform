/**
 * C6: makes free text safe to embed in a PostgREST `or=(…)` filter as
 * `col.ilike.*<term>*`. Returns '' when nothing searchable is left.
 *
 * Dropped (replaced by a space), so a search can never add a clause or widen
 * the match:
 *   `,` `(` `)`       the logic-tree separators — the only characters that can
 *                     end a value and start another condition;
 *   `:`               PostgREST's cast/modifier marker;
 *   `"` `'` `` ` `` `\`  quoting and escapes;
 *   `%` `*`           `ilike` wildcards (PostgREST turns `*` into `%`).
 *
 * Kept, because people search for emails, phone numbers and order numbers:
 *   `.` `@` `+` `-`   — inside a value PostgREST reads everything after the
 *                     operator up to the next `,`/`)`, so a dot cannot start a
 *                     new operator (`email.ilike.*a.b@c.com*` is one filter).
 *                     postgrest-js URL-encodes the value, so `+` is not a space.
 *   `_`               — the `ilike` single-character wildcard. It still matches
 *                     a literal `_` (so `first_last@…` is found); at worst it
 *                     also matches one other character there. It cannot add a
 *                     clause, and PostgREST offers no portable way to escape it
 *                     inside an `or=(…)` value.
 *
 * Review fix (b7debde #11): `.` used to be dropped, so an email search never
 * matched.
 */
export function sanitizeSearchTerm(raw: string | undefined): string {
  return (raw ?? '')
    .replace(/[,():*%\\"'`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}
