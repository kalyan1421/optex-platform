/**
 * C6: makes free text safe to embed in a PostgREST `or=(…)` filter. The
 * grammar's own characters — `,` `.` `(` `)` `:` — plus the `ilike` wildcards
 * and quotes are dropped rather than escaped, so a search can never add a
 * clause. Returns '' when nothing searchable is left.
 */
export function sanitizeSearchTerm(raw: string | undefined): string {
  return (raw ?? '')
    .replace(/[,.():*%\\"'`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}
