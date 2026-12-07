/**
 * Printable e-prescription (CR-01 R5).
 *
 * Same approach as `orders/invoice.ts`: a standalone HTML document in a new
 * window with print CSS, no PDF library and no server round-trip. Every value
 * is the one STORED on the issued prescription — a reprint, never a
 * recalculation from the consultation.
 */

import type { IssuedPrescription } from '@optex/api-client';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Signed dioptre value: `+1.25`, `-0.50`, `0.00`, or `—`. */
export function fmtDiopter(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return `${n > 0 ? '+' : ''}${n.toFixed(2)}`;
}

function fmtPlain(v: number | string | null | undefined, decimals: number): string {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(decimals) : '—';
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso.length === 10 ? `${iso}T00:00:00+03:00` : iso).toLocaleDateString('en-KE', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export function buildPrescriptionHtml(rx: IssuedPrescription, patientName: string | null): string {
  const eyes = [
    ['Right (OD)', rx.sphere_od, rx.cyl_od, rx.axis_od, rx.add_od, rx.pd_od, rx.va_od],
    ['Left (OS)', rx.sphere_os, rx.cyl_os, rx.axis_os, rx.add_os, rx.pd_os, rx.va_os],
  ] as const;
  const rows = eyes
    .map(
      ([label, sph, cyl, axis, add, pd, va]) =>
        `<tr><th>${label}</th><td>${fmtDiopter(sph)}</td><td>${fmtDiopter(cyl)}</td><td>${fmtPlain(
          axis,
          0,
        )}</td><td>${fmtDiopter(add)}</td><td>${fmtPlain(pd, 1)}</td><td>${esc(va ?? '—')}</td></tr>`,
    )
    .join('');
  const branch = rx.branch;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Prescription ${esc(rx.prescription_number)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Montserrat, Arial, Helvetica, sans-serif; color: #1A1A2E; margin: 32px; font-size: 13px; }
  h1 { font-size: 22px; margin: 0; color: #2E3192; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #2E3192; padding-bottom: 12px; margin-bottom: 16px; }
  .brand { font-weight: 700; font-size: 18px; }
  .muted { color: #6b7280; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; }
  .meta h3 { margin: 0 0 4px; font-size: 11px; text-transform: uppercase; color: #6b7280; letter-spacing: .04em; }
  table.rx { width: 100%; border-collapse: collapse; margin: 8px 0 16px; }
  table.rx th, table.rx td { border: 1px solid #d1d5db; padding: 8px; text-align: center; font-variant-numeric: tabular-nums; }
  table.rx thead th { background: #f3f4f6; font-size: 11px; text-transform: uppercase; color: #374151; }
  table.rx tbody th { text-align: left; }
  .notes { border: 1px solid #e5e7eb; border-radius: 6px; padding: 10px; white-space: pre-wrap; }
  .sign { margin-top: 40px; display: flex; justify-content: space-between; align-items: flex-end; }
  .sign .line { border-top: 1px solid #1A1A2E; width: 240px; padding-top: 4px; }
  .superseded { color: #E53935; font-weight: 700; border: 2px solid #E53935; padding: 6px 10px; display: inline-block; margin-bottom: 12px; }
  .foot { margin-top: 24px; font-size: 11px; color: #6b7280; }
  .toolbar { margin-bottom: 16px; }
  @media print {
    body { margin: 12mm; }
    .toolbar { display: none; }
    @page { size: A4; margin: 10mm; }
  }
</style>
</head>
<body>
  <div class="toolbar"><button onclick="window.print()">Print</button></div>
  <div class="head">
    <div>
      <div class="brand">Optex Opticians</div>
      <div class="muted">${esc(branch?.name ?? 'Kenya')}</div>
      ${branch?.address ? `<div class="muted">${esc(branch.address)}</div>` : ''}
      ${branch?.phone ? `<div class="muted">${esc(branch.phone)}</div>` : ''}
    </div>
    <div style="text-align:right">
      <h1>Spectacle Prescription</h1>
      <div>No. <strong>${esc(rx.prescription_number)}</strong></div>
      <div class="muted">Issued ${esc(fmtDate(rx.signed_at))}</div>
    </div>
  </div>
  ${rx.superseded_at ? '<div class="superseded">SUPERSEDED — replaced by an amended prescription</div>' : ''}
  <div class="meta">
    <div>
      <h3>Patient</h3>
      <div><strong>${esc(patientName ?? '—')}</strong></div>
    </div>
    <div>
      <h3>Valid until</h3>
      <div><strong>${esc(fmtDate(rx.valid_until))}</strong></div>
    </div>
  </div>
  <table class="rx">
    <thead><tr><th></th><th>SPH</th><th>CYL</th><th>AXIS</th><th>ADD</th><th>PD (mm)</th><th>VA</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  ${rx.pd ? `<div>Binocular PD: <strong>${fmtPlain(rx.pd, 1)} mm</strong></div>` : ''}
  ${
    rx.recommendations
      ? `<h3 style="font-size:11px;text-transform:uppercase;color:#6b7280;margin:16px 0 4px">Recommendations</h3><div class="notes">${esc(rx.recommendations)}</div>`
      : ''
  }
  <div class="sign">
    <div>
      <div class="line"><strong>${esc(rx.issued_by_name)}</strong><br /><span class="muted">Optometrist · Reg. No. ${esc(
        rx.issued_by_registration || 'not recorded',
      )}</span><br /><span class="muted">e-signed ${esc(
        new Date(rx.signed_at).toLocaleString('en-KE'),
      )}</span></div>
    </div>
  </div>
  <p class="foot">This prescription was issued electronically by Optex Opticians and is valid without a handwritten signature. Verify it by quoting its number at any Optex branch.</p>
</body>
</html>`;
}

/** Opens the printable prescription in a new window and starts printing. */
export function printPrescription(rx: IssuedPrescription, patientName: string | null): boolean {
  const win = window.open('', '_blank', 'noopener=no,width=900,height=1000');
  if (!win) return false;
  win.document.open();
  win.document.write(buildPrescriptionHtml(rx, patientName));
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 250);
  return true;
}
