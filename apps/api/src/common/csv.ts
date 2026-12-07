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

export function csvDocument(header: string[], rows: CsvCell[][]): string {
  const lines = [header.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  return `﻿${lines.join('\r\n')}\r\n`;
}
