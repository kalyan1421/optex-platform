/**
 * Printable e-prescription for the storefront (CR-01 R5). Mirrors the admin
 * panel's `components/admin/clinic/prescription-print.ts`: a standalone HTML
 * document opened in a new window with print CSS, every value the one stored
 * on the issued prescription.
 */

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** "+1.25", "-0.50", "0.00" — or "—" when the optometrist left it blank. */
export function formatDioptre(value) {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return (n > 0 ? '+' : '') + n.toFixed(2);
}

export function formatPlain(value, decimals) {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(decimals) : '—';
}

export function formatRxDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00+03:00` : iso);
  return d.toLocaleDateString('en-KE', {
    timeZone: 'Africa/Nairobi',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

/** True once `valid_until` (a Nairobi calendar date) has passed. */
export function isExpired(rx) {
  if (!rx?.valid_until) return false;
  const today = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
  return rx.valid_until < today;
}

export function buildPrescriptionHtml(rx, patientName) {
  const eyes = [
    ['Right (OD)', 'od'],
    ['Left (OS)', 'os'],
  ];
  const rows = eyes
    .map(
      ([label, k]) =>
        `<tr><th>${label}</th><td>${formatDioptre(rx[`sphere_${k}`])}</td><td>${formatDioptre(
          rx[`cyl_${k}`],
        )}</td><td>${formatPlain(rx[`axis_${k}`], 0)}</td><td>${formatDioptre(
          rx[`add_${k}`],
        )}</td><td>${formatPlain(rx[`pd_${k}`], 1)}</td><td>${esc(rx[`va_${k}`] ?? '—')}</td></tr>`,
    )
    .join('');
  const branch = rx.branch;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" />
<title>Prescription ${esc(rx.prescription_number)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Montserrat, Arial, Helvetica, sans-serif; color: #1A1A2E; margin: 32px; font-size: 13px; }
  h1 { font-size: 22px; margin: 0; color: #2E3192; }
  .head { display: flex; justify-content: space-between; border-bottom: 2px solid #2E3192; padding-bottom: 12px; margin-bottom: 16px; }
  .brand { font-weight: 700; font-size: 18px; }
  .muted { color: #6b7280; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; }
  .meta h3 { margin: 0 0 4px; font-size: 11px; text-transform: uppercase; color: #6b7280; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0 16px; }
  th, td { border: 1px solid #d1d5db; padding: 8px; text-align: center; }
  thead th { background: #f3f4f6; font-size: 11px; text-transform: uppercase; }
  tbody th { text-align: left; }
  .notes { border: 1px solid #e5e7eb; border-radius: 6px; padding: 10px; white-space: pre-wrap; }
  .sign { margin-top: 40px; border-top: 1px solid #1A1A2E; width: 260px; padding-top: 4px; }
  .superseded { color: #E53935; font-weight: 700; border: 2px solid #E53935; padding: 6px 10px; display: inline-block; margin-bottom: 12px; }
  .foot { margin-top: 24px; font-size: 11px; color: #6b7280; }
  .toolbar { margin-bottom: 16px; }
  @media print { body { margin: 12mm; } .toolbar { display: none; } @page { size: A4; margin: 10mm; } }
</style></head>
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
      <div class="muted">Issued ${esc(formatRxDate(rx.signed_at))}</div>
    </div>
  </div>
  ${rx.superseded_at ? '<div class="superseded">SUPERSEDED — replaced by an amended prescription</div>' : ''}
  <div class="meta">
    <div><h3>Patient</h3><strong>${esc(patientName ?? '—')}</strong></div>
    <div><h3>Valid until</h3><strong>${esc(formatRxDate(rx.valid_until))}</strong></div>
  </div>
  <table>
    <thead><tr><th></th><th>SPH</th><th>CYL</th><th>AXIS</th><th>ADD</th><th>PD (mm)</th><th>VA</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  ${rx.pd ? `<div>Binocular PD: <strong>${formatPlain(rx.pd, 1)} mm</strong></div>` : ''}
  ${rx.recommendations ? `<h3 style="font-size:11px;text-transform:uppercase;color:#6b7280">Recommendations</h3><div class="notes">${esc(rx.recommendations)}</div>` : ''}
  <div class="sign"><strong>${esc(rx.issued_by_name)}</strong><br /><span class="muted">Optometrist · Registration No. ${esc(rx.issued_by_registration || 'not recorded')} · e-signed</span></div>
  <p class="foot">Issued electronically by Optex Opticians; valid without a handwritten signature. Quote the prescription number at any Optex branch to verify it.</p>
</body></html>`;
}

/** Opens the printable prescription and starts printing. False if pop-ups are blocked. */
export function printPrescription(rx, patientName) {
  const win = window.open('', '_blank', 'noopener=no,width=900,height=1000');
  if (!win) return false;
  win.document.open();
  win.document.write(buildPrescriptionHtml(rx, patientName));
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 250);
  return true;
}

/**
 * "Use this prescription": remembered for the lens step so a configurator can
 * pre-fill from it, then the customer is sent to the eyeglasses listing. The
 * key and the `rx` query parameter are the contract a lens configurator reads.
 */
export const SELECTED_PRESCRIPTION_KEY = 'optex.selectedPrescriptionId';

export function rememberPrescription(id) {
  try {
    window.sessionStorage.setItem(SELECTED_PRESCRIPTION_KEY, id);
  } catch {
    // Private mode / storage disabled: the `rx` query parameter still carries it.
  }
}
