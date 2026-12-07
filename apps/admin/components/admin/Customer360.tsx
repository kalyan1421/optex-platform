'use client';

/**
 * Customer 360 (wave 3): one customer's profile, history and staff notes on
 * a single page, from `GET /admin/customers/:id/overview`.
 *
 * The server decides what the caller may see: a section the role cannot read
 * comes back `null` and is named in `hiddenSections`, so this page says so
 * instead of rendering an empty list that would read as "no history". A
 * branch-scoped caller only gets that branch's rows (`branchScope`).
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Calendar,
  CreditCard,
  Eye,
  FileText,
  Heart,
  Lock,
  MapPin,
  MessageSquare,
  ShoppingBag,
  Star,
  StickyNote,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatKes } from '@optex/ui';
import { CANCELLATION_REASONS } from '@optex/api-client';
import type { Customer360 as Customer360Data, Customer360Section } from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/skeleton';
import { LoadError, errorMessage, toastError } from '@/lib/feedback';
import { api } from '@/lib/api';

const SECTION_LABEL: Record<Customer360Section, string> = {
  orders: 'orders',
  payments: 'payments',
  appointments: 'appointments',
  prescriptions: 'prescriptions',
  eyeRecords: 'eye records',
  reviews: 'reviews',
};

const NOTE_MAX = 2000;

function fmtDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return withTime
    ? d.toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' })
    : d.toLocaleDateString('en-KE', { dateStyle: 'medium' });
}

function reasonLabel(code: string | null): string | null {
  if (!code) return null;
  return CANCELLATION_REASONS.find((r) => r.code === code)?.label ?? code;
}

function rx(n: number | null): string {
  if (n === null || n === undefined) return '—';
  return n > 0 ? `+${n.toFixed(2)}` : n.toFixed(2);
}

function StatusPill({ status }: { status: string }) {
  const s = status.toLowerCase();
  const tone =
    s.includes('cancel') || s.includes('fail') || s.includes('flag') || s === 'no_show'
      ? 'bg-red-50 text-[#E53935] border-red-200'
      : s.includes('pend') || s.includes('await') || s.includes('process')
        ? 'bg-amber-50 text-amber-700 border-amber-200'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200';
  return (
    <span
      className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-medium capitalize ${tone}`}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}

function Section({
  title,
  icon,
  section,
  items,
  hidden,
  empty,
  children,
}: {
  title: string;
  icon: ReactNode;
  section?: Customer360Section;
  items: unknown[] | null;
  hidden: Customer360Section[];
  empty: string;
  children: ReactNode;
}) {
  const isHidden = items === null || (section !== undefined && hidden.includes(section));
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          {icon}
          {title}
          {!isHidden && items && (
            <span className="text-sm font-normal text-gray-400">({items.length})</span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {isHidden ? (
          <p className="flex items-center gap-2 text-sm text-gray-500">
            <Lock className="h-4 w-4" />
            Hidden — your role can&apos;t see {section ? SECTION_LABEL[section] : title}.
          </p>
        ) : items && items.length === 0 ? (
          <p className="text-sm text-gray-500">{empty}</p>
        ) : (
          <div className="overflow-x-auto">{children}</div>
        )}
      </CardContent>
    </Card>
  );
}

const th = 'py-2 pr-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500';
const td = 'py-2 pr-3 align-top';

export function Customer360({ customerId }: { customerId: string }) {
  const [data, setData] = useState<Customer360Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [noteBody, setNoteBody] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api.admin.customers.overview(customerId));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [customerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const addNote = async () => {
    const body = noteBody.trim();
    if (!body) return;
    setSavingNote(true);
    try {
      const note = await api.admin.customers.addNote(customerId, body);
      setData((d) => (d ? { ...d, notes: [note, ...d.notes] } : d));
      setNoteBody('');
      toast.success('Note added');
    } catch (e) {
      toastError(e, 'Could not add the note');
    } finally {
      setSavingNote(false);
    }
  };

  const back = (
    <Link
      href="/customers"
      className="inline-flex items-center gap-1.5 text-sm text-[#2E3192] hover:underline"
    >
      <ArrowLeft className="h-4 w-4" />
      Back to customers
    </Link>
  );

  if (error) {
    return (
      <div className="space-y-4">
        {back}
        <LoadError message={error} onRetry={() => void load()} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-4">
        {back}
        <Skeleton className="h-28 w-full" />
        <div className="grid gap-4 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const { profile, stats, hiddenSections: hidden } = data;

  const statTiles: { label: string; value: string }[] = [
    { label: 'Orders', value: stats.orderCount === null ? '—' : String(stats.orderCount) },
    ...(stats.lifetimeSpendKes !== null
      ? [{ label: 'Lifetime spend', value: formatKes(stats.lifetimeSpendKes) }]
      : []),
    { label: 'Last order', value: fmtDate(stats.lastOrderAt) },
    {
      label: 'Appointments',
      value: stats.appointmentCount === null ? '—' : String(stats.appointmentCount),
    },
    { label: 'Wishlist', value: String(stats.wishlistCount) },
  ];

  return (
    <div className="space-y-6">
      {back}

      <Card>
        <CardContent className="flex flex-wrap items-start justify-between gap-4 pt-6">
          <div>
            <h2 className="text-2xl font-bold text-gray-900">
              {profile.fullName || 'Unnamed customer'}
            </h2>
            <div className="mt-1 space-y-0.5 text-sm text-gray-600">
              {profile.email && <div>{profile.email}</div>}
              {profile.phone && <div>{profile.phone}</div>}
              <div className="text-gray-400">Customer since {fmtDate(profile.createdAt)}</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {profile.deletedAt ? (
              <span className="rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-[#E53935]">
                Deleted {fmtDate(profile.deletedAt)}
              </span>
            ) : profile.deactivatedAt ? (
              <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                Deactivated {fmtDate(profile.deactivatedAt)}
              </span>
            ) : (
              <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                Active
              </span>
            )}
            {data.branchScope && (
              <span className="rounded-md border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs text-gray-600">
                Showing your branch only
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        {statTiles.map((s) => (
          <Card key={s.label}>
            <CardContent className="pt-5">
              <div className="text-xs font-medium uppercase tracking-wide text-gray-500">
                {s.label}
              </div>
              <div className="mt-1 text-xl font-semibold text-gray-900">{s.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <StickyNote className="h-4 w-4 text-[#2E3192]" />
            Staff notes
          </CardTitle>
          <CardDescription>Internal only — never shown to the customer.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {data.canAddNote && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void addNote();
              }}
            >
              <label htmlFor="customer-note" className="sr-only">
                New note
              </label>
              <textarea
                id="customer-note"
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                maxLength={NOTE_MAX}
                rows={3}
                placeholder="Add a note about this customer…"
                className="w-full rounded-md border border-gray-200 p-2 text-sm"
              />
              <div className="flex items-center justify-between">
                <span className="text-xs text-gray-400">
                  {noteBody.length}/{NOTE_MAX}
                </span>
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingNote || !noteBody.trim()}
                  className="bg-[#2E3192] hover:bg-[#2E3192]/90"
                >
                  {savingNote ? 'Saving…' : 'Add note'}
                </Button>
              </div>
            </form>
          )}
          {data.notes.length === 0 ? (
            <p className="text-sm text-gray-500">No notes yet.</p>
          ) : (
            <ul className="space-y-3">
              {data.notes.map((n) => (
                <li key={n.id} className="rounded-md border border-gray-100 bg-gray-50 p-3">
                  <p className="whitespace-pre-wrap text-sm text-gray-800">{n.body}</p>
                  <p className="mt-1 text-xs text-gray-500">
                    {n.author_name || 'Staff'} · {fmtDate(n.created_at, true)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Section
        title="Orders"
        icon={<ShoppingBag className="h-4 w-4 text-[#2E3192]" />}
        section="orders"
        items={data.orders}
        hidden={hidden}
        empty="No orders."
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b">
              <th className={th}>Order</th>
              <th className={th}>Date</th>
              <th className={th}>Status</th>
              <th className={th}>Payment</th>
              <th className={`${th} text-right`}>Total</th>
            </tr>
          </thead>
          <tbody>
            {data.orders?.map((o) => (
              <tr key={o.id} className="border-b last:border-0">
                <td className={td}>
                  <span className="font-medium text-gray-900">{o.order_number}</span>
                </td>
                <td className={td}>{fmtDate(o.created_at)}</td>
                <td className={td}>
                  <StatusPill status={o.status} />
                  {o.cancel_reason_code && (
                    <div className="mt-1 text-xs text-gray-500">
                      {reasonLabel(o.cancel_reason_code)}
                    </div>
                  )}
                </td>
                <td className={td}>
                  <span className="capitalize">{o.payment_status.replace(/_/g, ' ')}</span>
                  {o.payment_method && (
                    <span className="text-gray-400"> · {o.payment_method.toUpperCase()}</span>
                  )}
                </td>
                <td className={`${td} text-right font-medium`}>{formatKes(o.total_kes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section
        title="Payments"
        icon={<CreditCard className="h-4 w-4 text-[#2E3192]" />}
        section="payments"
        items={data.payments}
        hidden={hidden}
        empty="No payments."
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b">
              <th className={th}>Received</th>
              <th className={th}>Provider</th>
              <th className={th}>Reference</th>
              <th className={th}>Order</th>
              <th className={th}>Status</th>
              <th className={`${th} text-right`}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {data.payments?.map((p) => (
              <tr key={p.id} className="border-b last:border-0">
                <td className={td}>{fmtDate(p.received_at, true)}</td>
                <td className={td}>{p.provider === 'mpesa' ? 'M-Pesa' : 'Pesapal'}</td>
                <td className={`${td} font-mono text-xs`}>{p.reference ?? '—'}</td>
                <td className={td}>{p.order_number ?? '—'}</td>
                <td className={td}>
                  <StatusPill status={p.status} />
                </td>
                <td className={`${td} text-right font-medium`}>
                  {p.amount_kes === null ? '—' : formatKes(p.amount_kes)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section
        title="Appointments"
        icon={<Calendar className="h-4 w-4 text-[#2E3192]" />}
        section="appointments"
        items={data.appointments}
        hidden={hidden}
        empty="No appointments."
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b">
              <th className={th}>When</th>
              <th className={th}>Type</th>
              <th className={th}>Branch</th>
              <th className={th}>Status</th>
              <th className={th}>Notes</th>
            </tr>
          </thead>
          <tbody>
            {data.appointments?.map((a) => (
              <tr key={a.id} className="border-b last:border-0">
                <td className={td}>{fmtDate(a.scheduled_at, true)}</td>
                <td className={`${td} capitalize`}>{a.type.replace(/_/g, ' ')}</td>
                <td className={td}>{a.branch_name ?? '—'}</td>
                <td className={td}>
                  <StatusPill status={a.status} />
                </td>
                <td className={`${td} max-w-xs truncate text-gray-600`} title={a.notes ?? ''}>
                  {a.notes ?? '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section
        title="Prescriptions"
        icon={<FileText className="h-4 w-4 text-[#2E3192]" />}
        section="prescriptions"
        items={data.prescriptions}
        hidden={hidden}
        empty="No uploaded prescriptions."
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b">
              <th className={th}>Uploaded</th>
              <th className={th}>Status</th>
              <th className={th}>OD (SPH / CYL / AXIS)</th>
              <th className={th}>OS (SPH / CYL / AXIS)</th>
              <th className={th}>PD</th>
            </tr>
          </thead>
          <tbody>
            {data.prescriptions?.map((p) => (
              <tr key={p.id} className="border-b last:border-0">
                <td className={td}>{fmtDate(p.created_at)}</td>
                <td className={td}>
                  <StatusPill status={p.status} />
                </td>
                <td className={`${td} font-mono text-xs`}>
                  {rx(p.sphere_od)} / {rx(p.cyl_od)} / {p.axis_od ?? '—'}
                </td>
                <td className={`${td} font-mono text-xs`}>
                  {rx(p.sphere_os)} / {rx(p.cyl_os)} / {p.axis_os ?? '—'}
                </td>
                <td className={td}>{p.pd ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section
        title="Eye records"
        icon={<Eye className="h-4 w-4 text-[#2E3192]" />}
        section="eyeRecords"
        items={data.eyeRecords}
        hidden={hidden}
        empty="No eye-care intake records."
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b">
              <th className={th}>Submitted</th>
              <th className={th}>Name</th>
              <th className={th}>Status</th>
              <th className={th}>OD (SPH / CYL / AXIS / ADD)</th>
              <th className={th}>OS (SPH / CYL / AXIS / ADD)</th>
              <th className={th}>PD (R / L)</th>
            </tr>
          </thead>
          <tbody>
            {data.eyeRecords?.map((r) => (
              <tr key={r.id} className="border-b last:border-0">
                <td className={td}>{fmtDate(r.created_at)}</td>
                <td className={td}>{r.full_name}</td>
                <td className={td}>
                  <StatusPill status={r.status} />
                </td>
                <td className={`${td} font-mono text-xs`}>
                  {rx(r.sphere_od)} / {rx(r.cyl_od)} / {r.axis_od ?? '—'} / {rx(r.add_od)}
                </td>
                <td className={`${td} font-mono text-xs`}>
                  {rx(r.sphere_os)} / {rx(r.cyl_os)} / {r.axis_os ?? '—'} / {rx(r.add_os)}
                </td>
                <td className={td}>
                  {r.pd_od ?? '—'} / {r.pd_os ?? '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section
        title="Reviews"
        icon={<MessageSquare className="h-4 w-4 text-[#2E3192]" />}
        section="reviews"
        items={data.reviews}
        hidden={hidden}
        empty="No reviews."
      >
        <ul className="space-y-3">
          {data.reviews?.map((r) => (
            <li key={r.id} className="border-b pb-3 last:border-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="inline-flex items-center gap-0.5 text-amber-500">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star
                      key={i}
                      className={`h-3.5 w-3.5 ${i < r.rating ? 'fill-current' : 'text-gray-300'}`}
                    />
                  ))}
                </span>
                <span className="font-medium text-gray-900">
                  {r.product_name ?? 'Unknown product'}
                </span>
                <StatusPill status={r.status} />
                <span className="text-xs text-gray-400">{fmtDate(r.created_at)}</span>
              </div>
              {r.body && <p className="mt-1 text-sm text-gray-700">{r.body}</p>}
            </li>
          ))}
        </ul>
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section
          title="Wishlist"
          icon={<Heart className="h-4 w-4 text-[#2E3192]" />}
          items={data.wishlist}
          hidden={hidden}
          empty="Wishlist is empty."
        >
          <ul className="divide-y text-sm">
            {data.wishlist.map((w) => (
              <li key={w.product_id} className="flex items-center justify-between py-2">
                <div>
                  <div className="font-medium text-gray-900">
                    {w.product_name ?? 'Removed product'}
                    {w.is_active === false && (
                      <span className="ml-2 text-xs font-normal text-gray-400">(inactive)</span>
                    )}
                  </div>
                  <div className="text-xs text-gray-500">
                    {w.sku ?? '—'} · added {fmtDate(w.created_at)}
                  </div>
                </div>
                <div className="font-medium">
                  {w.price_kes === null ? '—' : formatKes(w.price_kes)}
                </div>
              </li>
            ))}
          </ul>
        </Section>

        <Section
          title="Addresses"
          icon={<MapPin className="h-4 w-4 text-[#2E3192]" />}
          items={data.addresses}
          hidden={hidden}
          empty="No saved addresses."
        >
          <ul className="space-y-3 text-sm">
            {data.addresses.map((a) => (
              <li key={a.id} className="rounded-md border border-gray-100 p-3">
                <div className="flex items-center gap-2 font-medium text-gray-900">
                  {a.label || a.name || 'Address'}
                  {a.is_default && (
                    <span className="rounded border border-indigo-200 bg-indigo-50 px-1.5 text-xs font-normal text-[#2E3192]">
                      Default
                    </span>
                  )}
                </div>
                <div className="text-gray-600">
                  {[a.name, a.address, a.city, a.county].filter(Boolean).join(', ') || '—'}
                </div>
                {a.phone && <div className="text-xs text-gray-500">{a.phone}</div>}
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
}
