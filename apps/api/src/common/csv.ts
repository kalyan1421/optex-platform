/**
 * Minimal RFC 4180 CSV writer for the admin exports (C6).
 *
 * Two things matter beyond quoting:
 *   - FORMULA INJECTION. A customer controls their name, and a cell that starts
 *     with `=`, `+`, `-`, `@`, tab or CR is executed as a formula by Excel /
 *     Sheets when the accountant opens the file. Such cells are prefixed with
 *     `'` (OWASP's recommendation) — except plain numbers, so a negative amount
 *     stays a number.
 *   - LINE ENDINGS are CRLF, and the document starts with a UTF-8 BOM so Excel
 *     reads names with accents correctly.
 */
export type CsvCell = string | number | boolean | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value !== 'number' && FORMULA_START.test(text) && !PLAIN_NUMBER.test(text)) {
    text = `'${text}`;
  }
  return /[",\r\n]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * SPEC-12 B: RFC 4180 reader for admin imports. Accepts a leading BOM, CRLF or
 * LF line endings, quoted fields with embedded commas, quotes ("") and line
 * breaks. Fully blank lines are dropped. Throws on an unterminated quote.
 */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const endRow = () => {
    row.push(field);
    if (!(row.length === 1 && row[0] === '')) rows.push(row);
    row = [];
    field = '';
  };
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (src[i + 1] === '\n') i += 1;
      endRow();
    } else if (ch === '\n') {
      endRow();
    } else {
      field += ch;
    }
    i += 1;
  }
  if (quoted) throw new Error('Unterminated quoted field');
  if (field !== '' || row.length > 0) endRow();
  return rows;
}

/**
 * Undoes {@link csvCell}'s formula guard on the way back in: `'=SUM` read from
 * one of our own exports becomes `=SUM` again. Only the guarded prefixes are
 * touched, so an apostrophe that is really part of a name ("'Lil") stays.
 */
export function unguardCsvCell(value: string): string {
  return /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;
}

export function csvDocument(header: string[], rows: CsvCell[][]): string {
  const lines = [header.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  return `﻿${lines.join('\r\n')}\r\n`;
}
