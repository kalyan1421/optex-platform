'use client';

import Link from 'next/link';
import {
  formatDioptre,
  formatPlain,
  formatRxDate,
  isExpired,
  printPrescription,
  rememberPrescription,
} from '@/lib/prescription-print';

const EYES = [
  { key: 'od', label: 'Right eye (OD)' },
  { key: 'os', label: 'Left eye (OS)' },
];

export function RxStatus({ rx }) {
  if (rx.superseded_at) {
    return (
      <span className="rounded bg-gray-100 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-gray-600">
        Superseded
      </span>
    );
  }
  if (isExpired(rx)) {
    return (
      <span className="rounded bg-red-50 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-red-600">
        Expired
      </span>
    );
  }
  return (
    <span className="rounded bg-green-50 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-green-700">
      Valid
    </span>
  );
}

/** The SPH/CYL/AXIS/ADD/PD grid of an issued prescription. */
export function RxTable({ rx }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-center text-sm">
        <thead>
          <tr className="bg-[#fafbfc] text-[11px] uppercase tracking-wide text-gray-500">
            <th scope="col" className="px-3 py-2 text-left">
              Eye
            </th>
            <th scope="col" className="px-3 py-2">
              SPH
            </th>
            <th scope="col" className="px-3 py-2">
              CYL
            </th>
            <th scope="col" className="px-3 py-2">
              AXIS
            </th>
            <th scope="col" className="px-3 py-2">
              ADD
            </th>
            <th scope="col" className="px-3 py-2">
              PD
            </th>
          </tr>
        </thead>
        <tbody>
          {EYES.map((eye) => (
            <tr key={eye.key} className="border-t border-gray-100 tabular-nums">
              <th scope="row" className="px-3 py-2 text-left font-semibold text-[#1a1a1a]">
                {eye.label}
              </th>
              <td className="px-3 py-2">{formatDioptre(rx[`sphere_${eye.key}`])}</td>
              <td className="px-3 py-2">{formatDioptre(rx[`cyl_${eye.key}`])}</td>
              <td className="px-3 py-2">{formatPlain(rx[`axis_${eye.key}`], 0)}</td>
              <td className="px-3 py-2">{formatDioptre(rx[`add_${eye.key}`])}</td>
              <td className="px-3 py-2">{formatPlain(rx[`pd_${eye.key}`], 1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Actions shared by the list and detail views. */
export function RxActions({ rx, patientName, onPrintBlocked, showDetailLink = false }) {
  const usable = !rx.superseded_at && !isExpired(rx);
  return (
    <div className="flex flex-wrap gap-2">
      {showDetailLink && (
        <Link
          href={`/profile/prescriptions/${rx.id}`}
          className="text-brand-blue rounded-full border border-gray-200 px-4 py-2 text-[13px] font-bold hover:bg-gray-50"
        >
          View details
        </Link>
      )}
      <button
        type="button"
        onClick={() => {
          if (!printPrescription(rx, patientName)) onPrintBlocked?.();
        }}
        className="rounded-full border border-gray-200 px-4 py-2 text-[13px] font-bold text-[#1a1a1a] hover:bg-gray-50"
      >
        Print
      </button>
      {usable && (
        <Link
          href={`/category/eyeglasses?rx=${encodeURIComponent(rx.id)}`}
          onClick={() => rememberPrescription(rx.id)}
          className="bg-brand-blue rounded-full px-4 py-2 text-[13px] font-bold text-white hover:bg-[#1e2461]"
        >
          Use this prescription
        </Link>
      )}
    </div>
  );
}

export function RxMeta({ rx }) {
  return (
    <p className="text-[13px] text-gray-500">
      Issued {formatRxDate(rx.signed_at)} by {rx.issued_by_name}
      {rx.branch?.name ? ` · ${rx.branch.name}` : ''} · valid until {formatRxDate(rx.valid_until)}
    </p>
  );
}
