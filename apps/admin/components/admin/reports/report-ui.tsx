'use client';

/**
 * Shared pieces for the CR-01 R3/R4 report pages: the date-range picker,
 * sortable column header, change badge and a plain CSS bar.
 */

import { ArrowDown, ArrowUp, ArrowUpDown, TrendingDown, TrendingUp } from 'lucide-react';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';

export type RangePreset = '7d' | '30d' | '90d' | 'mtd' | 'custom';

const pad = (n: number) => String(n).padStart(2, '0');

/** Local `YYYY-MM-DD` (the admin runs in Kenya, matching the API's Nairobi days). */
export function isoDay(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoDay(d);
}

/** Inclusive `from`/`to` for a preset (custom returns the given values). */
export function presetRange(
  preset: RangePreset,
  custom: { from: string; to: string },
): { from: string; to: string } {
  const today = isoDay(new Date());
  switch (preset) {
    case '7d':
      return { from: daysAgo(6), to: today };
    case '30d':
      return { from: daysAgo(29), to: today };
    case '90d':
      return { from: daysAgo(89), to: today };
    case 'mtd': {
      const d = new Date();
      return { from: isoDay(new Date(d.getFullYear(), d.getMonth(), 1)), to: today };
    }
    default:
      return custom;
  }
}

const PRESET_LABELS: Record<RangePreset, string> = {
  '7d': '7D',
  '30d': '30D',
  '90d': '90D',
  mtd: 'Month',
  custom: 'Custom',
};

export function DateRangePicker({
  preset,
  onPreset,
  customFrom,
  customTo,
  onCustomFrom,
  onCustomTo,
}: {
  preset: RangePreset;
  onPreset: (p: RangePreset) => void;
  customFrom: string;
  customTo: string;
  onCustomFrom: (v: string) => void;
  onCustomTo: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex gap-1" role="group" aria-label="Date range">
        {(Object.keys(PRESET_LABELS) as RangePreset[]).map((p) => (
          <Button
            key={p}
            size="sm"
            variant={preset === p ? 'default' : 'outline'}
            aria-pressed={preset === p}
            onClick={() => onPreset(p)}
            className={preset === p ? 'bg-[#141776] hover:bg-[#0f1258]' : ''}
          >
            {PRESET_LABELS[p]}
          </Button>
        ))}
      </div>
      {preset === 'custom' && (
        <>
          <Input
            type="date"
            aria-label="From date"
            value={customFrom}
            max={customTo || undefined}
            onChange={(e) => onCustomFrom(e.target.value)}
            className="h-8 w-40"
          />
          <Input
            type="date"
            aria-label="To date"
            value={customTo}
            min={customFrom || undefined}
            onChange={(e) => onCustomTo(e.target.value)}
            className="h-8 w-40"
          />
        </>
      )}
    </div>
  );
}

/** Clickable column header that toggles sort. */
export function SortHeader<S extends string>({
  label,
  column,
  sort,
  dir,
  onSort,
  align = 'left',
  title,
}: {
  label: string;
  column: S;
  sort: S;
  dir: 'asc' | 'desc';
  onSort: (column: S) => void;
  align?: 'left' | 'right';
  title?: string;
}) {
  const active = sort === column;
  const Icon = !active ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={`whitespace-nowrap px-2 py-2 text-xs font-medium text-gray-500 ${
        align === 'right' ? 'text-right' : 'text-left'
      }`}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        title={title}
        className={`inline-flex items-center gap-1 hover:text-gray-900 ${
          active ? 'text-gray-900' : ''
        }`}
      >
        {label}
        <Icon className="h-3 w-3" aria-hidden />
      </button>
    </th>
  );
}

/** "+12.5%" / "−4%" / "new" badge for a change-vs-previous figure. */
export function ChangeBadge({ value }: { value: number | null }) {
  if (value == null) return <span className="text-xs text-gray-400">new</span>;
  const up = value > 0;
  const flat = value === 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-medium ${
        flat ? 'text-gray-500' : up ? 'text-green-600' : 'text-red-500'
      }`}
    >
      {!flat && <Icon className="h-3 w-3" aria-hidden />}
      {up ? '+' : ''}
      {value}%
    </span>
  );
}

/** Horizontal CSS bar (no chart dependency). `value / max` of the track. */
export function Bar({
  value,
  max,
  className = 'bg-[#141776]',
}: {
  value: number;
  max: number;
  className?: string;
}) {
  const width = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="h-2 w-full rounded-full bg-gray-100" aria-hidden>
      <div className={`h-2 rounded-full ${className}`} style={{ width: `${width}%` }} />
    </div>
  );
}

export function fmtNum(n: number | null | undefined, suffix = ''): string {
  if (n == null) return '—';
  return `${n.toLocaleString('en-KE')}${suffix}`;
}

export function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-KE', { dateStyle: 'medium' });
}

export function periodLabel(p: { from: string; to: string }): string {
  const f = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString('en-KE', { dateStyle: 'medium' });
  return `${f(p.from)} – ${f(p.to)}`;
}
