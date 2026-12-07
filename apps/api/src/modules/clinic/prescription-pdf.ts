/**
 * Server-side PDF of an issued e-prescription (R5 clinic follow-ups).
 *
 * `pdf-lib` (pure JS, no native deps, no headless browser) draws the same
 * fields as the admin/web print view (`prescription-print.ts`): OPTEX header,
 * branch, prescription number, issue and validity dates, patient, the per-eye
 * table (SPH, CYL, AXIS, ADD, PD, VA), binocular PD, recommendations, the
 * optometrist's name and registration number, and the e-signature line.
 *
 * Every value is the one STORED on the issued prescription — a re-render,
 * never a recalculation from the consultation. `prescriptionPdfLines` is the
 * exact text drawn, exported so tests can check the content without parsing
 * a compressed PDF.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';

export interface PrescriptionPdfEye {
  sphere: number | string | null;
  cyl: number | string | null;
  axis: number | string | null;
  add: number | string | null;
  pd: number | string | null;
  va: string | null;
}

export interface PrescriptionPdfData {
  prescriptionNumber: string;
  patientName: string | null;
  branchName: string | null;
  branchAddress: string | null;
  branchPhone: string | null;
  /** ISO timestamp */
  signedAt: string;
  /** YYYY-MM-DD */
  validUntil: string;
  optometristName: string;
  registrationNumber: string | null;
  superseded: boolean;
  od: PrescriptionPdfEye;
  os: PrescriptionPdfEye;
  /** Binocular PD */
  pd: number | string | null;
  recommendations: string | null;
}

const BRAND_BLUE = rgb(0x2e / 255, 0x31 / 255, 0x92 / 255);
const BRAND_RED = rgb(0xe5 / 255, 0x39 / 255, 0x35 / 255);
const DARK = rgb(0x1a / 255, 0x1a / 255, 0x2e / 255);
const MUTED = rgb(0.42, 0.45, 0.5);
const RULE = rgb(0.82, 0.84, 0.86);

/** Shown when the optometrist has no registration number on file. */
export const REGISTRATION_PLACEHOLDER = 'Not recorded';

/** Signed dioptre value: `+1.25`, `-0.50`, `0.00`, or `-` when absent. */
export function fmtDiopter(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '-';
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return `${n > 0 ? '+' : ''}${n.toFixed(2)}`;
}

function fmtPlain(v: number | string | null | undefined, decimals: number): string {
  if (v === null || v === undefined || v === '') return '-';
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(decimals) : '-';
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** `07 December 2026` in Nairobi time (fixed +03:00). */
export function fmtDate(iso: string): string {
  const d =
    iso.length === 10 ? new Date(`${iso}T00:00:00+03:00`) : new Date(new Date(iso).getTime());
  const local = new Date(d.getTime() + 3 * 60 * 60 * 1000);
  return `${String(local.getUTCDate()).padStart(2, '0')} ${MONTHS[local.getUTCMonth()]} ${local.getUTCFullYear()}`;
}

/**
 * The standard fonts only encode WinAnsi. Anything else (an emoji or a
 * non-Latin name) would make pdf-lib throw, so it is folded to its closest
 * Latin form or replaced — a printable prescription beats a 500.
 */
export function pdfSafe(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff]/g, '?');
}

/** Every line of text the PDF draws, in order (what tests assert on). */
export function prescriptionPdfLines(data: PrescriptionPdfData): string[] {
  const lines = [
    'OPTEX OPTICIANS',
    'Spectacle Prescription',
    `No. ${data.prescriptionNumber}`,
    `Issued ${fmtDate(data.signedAt)}`,
    data.branchName ?? 'Kenya',
  ];
  if (data.branchAddress) lines.push(data.branchAddress);
  if (data.branchPhone) lines.push(data.branchPhone);
  if (data.superseded) lines.push('SUPERSEDED - replaced by an amended prescription');
  lines.push('Patient', data.patientName ?? '-', 'Valid until', fmtDate(data.validUntil));
  lines.push(...eyeRows(data).flat());
  if (data.pd !== null && data.pd !== undefined && data.pd !== '') {
    lines.push(`Binocular PD: ${fmtPlain(data.pd, 1)} mm`);
  }
  if (data.recommendations) lines.push('Recommendations', data.recommendations);
  lines.push(
    data.optometristName,
    `Optometrist - Registration No. ${data.registrationNumber || REGISTRATION_PLACEHOLDER}`,
    `e-signed ${fmtDate(data.signedAt)}`,
    'This prescription was issued electronically by Optex Opticians and is valid without a handwritten signature.',
    'Verify it by quoting its number at any Optex branch.',
  );
  return lines.map(pdfSafe);
}

const TABLE_HEAD = ['', 'SPH', 'CYL', 'AXIS', 'ADD', 'PD (mm)', 'VA'];

function eyeRows(data: PrescriptionPdfData): string[][] {
  const row = (label: string, e: PrescriptionPdfEye) => [
    label,
    fmtDiopter(e.sphere),
    fmtDiopter(e.cyl),
    fmtPlain(e.axis, 0),
    fmtDiopter(e.add),
    fmtPlain(e.pd, 1),
    e.va || '-',
  ];
  return [TABLE_HEAD, row('Right (OD)', data.od), row('Left (OS)', data.os)];
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && line) {
        out.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    out.push(line);
  }
  return out;
}

/** Renders the prescription as an A4 PDF. */
export async function buildPrescriptionPdf(data: PrescriptionPdfData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(`Prescription ${data.prescriptionNumber}`));
  doc.setAuthor('Optex Opticians');
  doc.setSubject(pdfSafe(`Spectacle prescription for ${data.patientName ?? 'patient'}`));
  doc.setCreator('OPTEX API');
  doc.setProducer('OPTEX API (pdf-lib)');
  doc.setCreationDate(new Date(data.signedAt));

  const page: PDFPage = doc.addPage([595.28, 841.89]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const { width, height } = page.getSize();
  const M = 40;
  const text = (
    s: string,
    x: number,
    y: number,
    opts: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb> } = {},
  ) =>
    page.drawText(pdfSafe(s), {
      x,
      y,
      size: opts.size ?? 10,
      font: opts.font ?? regular,
      color: opts.color ?? DARK,
    });
  const right = (s: string, y: number, size: number, font: PDFFont, color = DARK) =>
    text(s, width - M - font.widthOfTextAtSize(pdfSafe(s), size), y, { size, font, color });

  // Header band.
  page.drawRectangle({ x: 0, y: height - 70, width, height: 70, color: BRAND_BLUE });
  page.drawRectangle({ x: 0, y: height - 74, width, height: 4, color: BRAND_RED });
  text('OPTEX OPTICIANS', M, height - 44, { size: 20, font: bold, color: rgb(1, 1, 1) });
  right('Spectacle Prescription', height - 40, 13, bold, rgb(1, 1, 1));

  let y = height - 100;
  text(data.branchName ?? 'Kenya', M, y, { size: 11, font: bold });
  right(`No. ${data.prescriptionNumber}`, y, 11, bold);
  y -= 14;
  if (data.branchAddress) text(data.branchAddress, M, y, { color: MUTED });
  right(`Issued ${fmtDate(data.signedAt)}`, y, 10, regular, MUTED);
  y -= 14;
  if (data.branchPhone) {
    text(data.branchPhone, M, y, { color: MUTED });
    y -= 14;
  }
  page.drawLine({
    start: { x: M, y: y - 4 },
    end: { x: width - M, y: y - 4 },
    thickness: 1.5,
    color: BRAND_BLUE,
  });
  y -= 28;

  if (data.superseded) {
    const label = 'SUPERSEDED - replaced by an amended prescription';
    page.drawRectangle({
      x: M,
      y: y - 6,
      width: bold.widthOfTextAtSize(label, 11) + 16,
      height: 22,
      borderColor: BRAND_RED,
      borderWidth: 1.5,
    });
    text(label, M + 8, y, { size: 11, font: bold, color: BRAND_RED });
    y -= 34;
  }

  text('PATIENT', M, y, { size: 8, font: bold, color: MUTED });
  text('VALID UNTIL', width / 2, y, { size: 8, font: bold, color: MUTED });
  y -= 15;
  text(data.patientName ?? '-', M, y, { size: 12, font: bold });
  text(fmtDate(data.validUntil), width / 2, y, { size: 12, font: bold });
  y -= 30;

  // Refraction table.
  const rows = eyeRows(data);
  const colW = [(width - 2 * M) * 0.22, ...Array(6).fill(((width - 2 * M) * 0.78) / 6)];
  const rowH = 24;
  rows.forEach((row, r) => {
    const top = y - r * rowH;
    if (r === 0) {
      page.drawRectangle({
        x: M,
        y: top - rowH + 6,
        width: width - 2 * M,
        height: rowH,
        color: rgb(0.95, 0.96, 0.97),
      });
    }
    let x = M;
    row.forEach((cell, c) => {
      const font = r === 0 || c === 0 ? bold : regular;
      const size = r === 0 ? 8 : 10;
      const w = font.widthOfTextAtSize(pdfSafe(cell), size);
      const cx = c === 0 ? x + 6 : x + (colW[c] - w) / 2;
      text(cell, cx, top - 10, { size, font });
      x += colW[c];
    });
    page.drawLine({
      start: { x: M, y: top - rowH + 6 },
      end: { x: width - M, y: top - rowH + 6 },
      thickness: 0.75,
      color: RULE,
    });
  });
  y -= rows.length * rowH + 16;

  if (data.pd !== null && data.pd !== undefined && data.pd !== '') {
    text(`Binocular PD: ${fmtPlain(data.pd, 1)} mm`, M, y, { size: 10, font: bold });
    y -= 24;
  }

  if (data.recommendations) {
    text('RECOMMENDATIONS', M, y, { size: 8, font: bold, color: MUTED });
    y -= 15;
    for (const line of wrap(pdfSafe(data.recommendations), regular, 10, width - 2 * M)) {
      if (y < 170) break;
      text(line, M, y);
      y -= 13;
    }
    y -= 10;
  }

  // Signature block, anchored near the foot of the page.
  const sigY = Math.min(y - 30, 150);
  page.drawLine({
    start: { x: M, y: sigY + 16 },
    end: { x: M + 240, y: sigY + 16 },
    thickness: 1,
    color: DARK,
  });
  text(data.optometristName, M, sigY, { size: 11, font: bold });
  text(
    `Optometrist - Registration No. ${data.registrationNumber || REGISTRATION_PLACEHOLDER}`,
    M,
    sigY - 14,
    { color: MUTED },
  );
  text(`e-signed ${fmtDate(data.signedAt)}`, M, sigY - 28, { color: MUTED });

  text(
    'This prescription was issued electronically by Optex Opticians and is valid without a handwritten signature.',
    M,
    60,
    { size: 8, color: MUTED },
  );
  text('Verify it by quoting its number at any Optex branch.', M, 49, { size: 8, color: MUTED });

  return doc.save();
}
