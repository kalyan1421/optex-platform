'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { resolveImageUrl } from '@/lib/product-image';
import { useAuth } from '@/context/AuthContext';
import { formatKesNumber } from '@optex/ui/lib/format';
import CancelOrder from '@/components/orders/CancelOrder';
import RescheduleAppointment from '@/components/appointments/RescheduleAppointment';
import { api } from '@/lib/api';
import ProfileDetailsForm from '@/components/profile/ProfileDetailsForm';
import PrescriptionUpload from '@/components/prescriptions/PrescriptionUpload';
import LoadFailed from '@/components/support/LoadFailed';
import PageLoading from '@/components/support/PageLoading';
import { useBranches } from '@/components/branches/useBranches';
import { useLoad } from '@/components/support/useLoad';
import { cancelAppointment } from '@/lib/bookings';
import { openFile } from '@/lib/open-file';
import { paymentMethodLabel } from '@/lib/payment-labels';
import { customerErrorMessage } from '@/lib/errors';
import { isPayable } from '@/lib/payments';
import { signInPath } from '@/lib/same-site-path';

// Icons
const VerifyBadgeIcon = () => (
  <svg className="text-brand-blue h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z" />
  </svg>
);

const DownloadIcon = () => (
  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
    />
  </svg>
);

const TableIcon = () => (
  <svg
    className="text-brand-blue h-5 w-5"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
    />
  </svg>
);

const VirtualLensIcon = () => (
  <svg
    className="h-6 w-6 text-white"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
    />
  </svg>
);

const HistoryNavIcon = () => (
  <svg
    className="text-brand-blue h-5 w-5"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
    />
  </svg>
);

const RightArrowIcon = () => (
  <svg
    className="h-4 w-4 text-gray-300"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    viewBox="0 0 24 24"
  >
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
  </svg>
);

const ShieldCheckIcon = () => (
  <svg
    className="h-8 w-8 text-gray-800"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
    />
  </svg>
);

const EyeGlyphIcon = () => (
  <svg
    className="text-brand-blue h-5 w-5"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"
    />
    <circle cx="12" cy="12" r="2.75" />
  </svg>
);

const ClockIcon = () => (
  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 8v4l2.5 2.5M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
    />
  </svg>
);

const PinIcon = () => (
  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M17.657 16.657L13.414 20.9a2 2 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
    />
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
  </svg>
);

const ApptNavIcon = () => (
  <svg
    className="text-brand-blue h-5 w-5"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
    />
  </svg>
);

const CalendarPlainIcon = () => (
  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
    />
  </svg>
);

const RxEmptyIcon = () => (
  <svg
    className="text-brand-blue h-7 w-7"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
    />
  </svg>
);

const STATUS_STYLES = {
  delivered: 'bg-green-50 text-green-700 border-green-200',
  dispatched: 'bg-blue-50 text-blue-700 border-blue-200',
  processing: 'bg-yellow-50 text-yellow-700 border-yellow-200',
  pending_payment: 'bg-gray-50 text-gray-600 border-gray-200',
  cancelled: 'bg-red-50 text-red-700 border-red-200',
};

const STATUS_DOTS = {
  delivered: 'bg-green-500',
  dispatched: 'bg-blue-500',
  processing: 'bg-yellow-500',
  pending_payment: 'bg-gray-400',
  cancelled: 'bg-red-500',
};

function statusLabel(s) {
  return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('en-KE', {
    timeZone: 'Africa/Nairobi',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

// ─── Prescription formatting ─────────────────────────────────────────────────

/** The two eyes of an RX, in the order an optician reads them. */
const RX_EYES = [
  { key: 'od', abbr: 'OD', name: 'Right eye' },
  { key: 'os', abbr: 'OS', name: 'Left eye' },
];

/**
 * Dioptre values always carry a sign and two decimals — "+1.25", "-0.75" —
 * because in an RX the sign is the clinically meaningful part, not decoration.
 * Returns null (not a placeholder) when the optician left the field blank, so
 * the caller decides how an absent measurement is rendered.
 */
function formatDioptre(value) {
  if (value == null) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return (n > 0 ? '+' : '') + n.toFixed(2);
}

/** Axis runs 1-180 and is conventionally written zero-padded to three digits. */
function formatAxis(value) {
  if (value == null) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return String(Math.round(n)).padStart(3, '0') + '\u00B0';
}

// ─── Appointment formatting ──────────────────────────────────────────────────

const APPT_STATUS_STYLES = {
  pending: 'border-amber-200 bg-amber-50 text-amber-700',
  confirmed: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  rescheduled: 'border-blue-200 bg-blue-50 text-blue-700',
  completed: 'border-gray-200 bg-gray-50 text-gray-600',
  cancelled: 'border-red-200 bg-red-50 text-red-700',
};

const APPT_STATUS_DOTS = {
  pending: 'bg-amber-500',
  confirmed: 'bg-emerald-500',
  rescheduled: 'bg-blue-500',
  completed: 'bg-gray-400',
  cancelled: 'bg-red-500',
};

const APPT_TYPE_LABELS = {
  eye_test: 'Eye Test',
  frame_fitting: 'Frame Fitting',
  consultation: 'Consultation',
};

function apptTypeLabel(type) {
  return APPT_TYPE_LABELS[type] ?? statusLabel(String(type ?? 'appointment'));
}

/**
 * Bookings are stored as UTC timestamptz but are always *about* a wall-clock
 * time in the branch, so every appointment formatter pins Africa/Nairobi
 * explicitly. Without it a customer travelling abroad sees their Nairobi eye
 * test shifted into a different hour, or a different day.
 */
const NAIROBI = 'Africa/Nairobi';

function formatApptDate(iso) {
  return new Date(iso).toLocaleDateString('en-KE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: NAIROBI,
  });
}

function formatApptTime(iso) {
  return new Date(iso).toLocaleTimeString('en-KE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: NAIROBI,
  });
}

/** Day number + short month, for the date tile on an upcoming booking. */
function apptDayParts(iso) {
  const d = new Date(iso);
  return {
    day: d.toLocaleDateString('en-KE', { day: '2-digit', timeZone: NAIROBI }),
    month: d.toLocaleDateString('en-KE', { month: 'short', timeZone: NAIROBI }).toUpperCase(),
  };
}

/**
 * "Upcoming" is both a clock question and a status question: a cancelled or
 * already-completed booking is history even if its slot has not arrived yet.
 */
function isUpcoming(appt, now) {
  if (appt.status === 'cancelled' || appt.status === 'completed') return false;
  return new Date(appt.scheduled_at).getTime() >= now;
}

export default function Page() {
  const router = useRouter();
  const { user, loading: authLoading, signOut } = useAuth();
  const userId = user?.id ?? null;

  // Each section loads, fails and tries again on its own. Everything here is
  // scoped to the caller by the API (their JWT), so there is no id to pass.
  const me = useLoad(userId, () => api.account.me(), 'your details');
  const orders = useLoad(userId, () => api.orders.list(), 'your orders');
  const prescriptions = useLoad(
    userId,
    async () => (await api.prescriptions.listMine()) ?? [],
    'your prescription',
  );
  const eyeRecords = useLoad(
    userId,
    async () => (await api.eyeRecords.listMine()) ?? [],
    'your eye-care records',
  );
  const appointments = useLoad(
    userId,
    async () => (await api.appointments.listMine()) ?? [],
    'your appointments',
  );
  // An appointment row carries only `branch_id`. A failure here is cosmetic:
  // the bookings still render, just without a branch name.
  const { branches } = useBranches();
  const branchNames = Object.fromEntries(branches.map((b) => [b.id, b.name]));

  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState('');
  const [rxDownloading, setRxDownloading] = useState(false);
  const [rxDownloadError, setRxDownloadError] = useState('');
  const [cancellingId, setCancellingId] = useState(null);
  const [cancelError, setCancelError] = useState('');

  const prescription = prescriptions.data?.[0] ?? null;
  /**
   * After an upload the newly created row IS the latest prescription, so it
   * replaces what the card shows rather than requiring a reload. It arrives
   * `pending`, which the status pill below already renders.
   */
  const handleRxUploaded = (created) => {
    if (!created) return;
    // Already listed when an earlier try had arrived although its answer did not.
    prescriptions.setData((rows) => [created, ...rows.filter((row) => row.id !== created.id)]);
  };

  const [signingOut, setSigningOut] = useState(false);
  // Signing out goes to the home page, not to "please sign in".
  const leaving = useRef(false);

  useEffect(() => {
    if (!authLoading && !userId) {
      if (!leaving.current) router.push(signInPath('/profile'));
    }
  }, [userId, authLoading, router]);

  async function handleSignOut() {
    leaving.current = true;
    setSigningOut(true);
    await signOut();
    // A full page load, so nothing read for this customer stays in memory.
    window.location.assign('/');
  }

  async function handleDownloadRx() {
    if (!prescription || rxDownloading) return;
    setRxDownloading(true);
    setRxDownloadError('');
    try {
      // The bucket is private; the API ownership-checks and hands back a
      // short-lived signed URL rather than a permanent public link.
      await openFile(async () => (await api.prescriptions.download(prescription.id)).url);
    } catch (error) {
      console.error('Could not download prescription:', error);
      setRxDownloadError(customerErrorMessage(error, 'Could not open that file.'));
    } finally {
      setRxDownloading(false);
    }
  }

  async function handleCancelAppointment({ id, type, scheduled_at: at }) {
    const visit = `${apptTypeLabel(type)} on ${formatApptDate(at)} at ${formatApptTime(at)}`;
    if (!confirm(`Cancel your ${visit}? This cannot be undone.`)) return;
    setCancellingId(id);
    setCancelError('');
    try {
      const updated = await cancelAppointment(id);
      appointments.setData((rows) => rows.map((a) => (a.id === id ? { ...a, ...updated } : a)));
    } catch (error) {
      console.error('Could not cancel appointment:', error);
      setCancelError(
        customerErrorMessage(error, 'Your appointment was not cancelled. Please try again.'),
      );
    } finally {
      setCancellingId(null);
    }
  }

  /** The API answers with 20 orders at a time. */
  async function loadMoreOrders() {
    setLoadingMore(true);
    setMoreError('');
    try {
      const next = await api.orders.list({ page: orders.data.page + 1 });
      orders.setData((shown) => {
        // An order placed meanwhile moves the pages along by one.
        const known = new Set(shown.data.map((o) => o.id));
        return { ...next, data: [...shown.data, ...next.data.filter((o) => !known.has(o.id))] };
      });
    } catch (error) {
      console.error('Could not load more orders:', error);
      setMoreError(customerErrorMessage(error, 'Could not load more orders. Please try again.'));
    } finally {
      setLoadingMore(false);
    }
  }

  if (authLoading || !userId) return <PageLoading />;

  const displayName =
    me.data?.full_name || user?.user_metadata?.full_name || user?.email || 'Customer';
  const shortId = user?.id?.slice(0, 8).toUpperCase() ?? '—';
  const memberSince = user?.created_at ? formatDate(user.created_at) : '—';

  // Split once, here, so the two lists below stay pure markup. Upcoming reads
  // soonest-first (the next visit is the useful one); history reads
  // newest-first (the last visit is the useful one).
  const nowMs = Date.now();
  const allAppts = appointments.data ?? [];
  const upcomingAppts = allAppts
    .filter((a) => isUpcoming(a, nowMs))
    .sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at));
  const pastAppts = allAppts
    .filter((a) => !isUpcoming(a, nowMs))
    .sort((a, b) => new Date(b.scheduled_at) - new Date(a.scheduled_at));

  /** "3 placed", or no number at all until there is one to give. */
  const count = (section, text) =>
    section.data !== undefined ? text : section.error ? 'Could not be loaded' : 'Loading…';
  const orderCount = orders.data?.total ?? 0;
  const orderRows = orders.data?.data ?? [];

  return (
    <div className="min-h-screen bg-[#f4f6f8] pb-16 pt-[15px] sm:pb-24">
      <div className="site-container">
        {/* Identity header. Phone audit R14: the membership-card hero (with a
            decorative barcode) filled the first screen, and the page then had
            four separate ways into prescriptions. One compact header, then
            every account destination as a row. */}
        <div className="mb-6 flex items-center gap-4 rounded-[24px] bg-[#1A1A2E] p-5 text-white shadow-lg sm:mb-8 sm:gap-6 sm:rounded-[32px] sm:p-8">
          <div className="relative flex-shrink-0">
            <div className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-white/40 bg-white/10 sm:h-24 sm:w-24">
              <span className="select-none text-[26px] font-black sm:text-[36px]">
                {displayName.charAt(0).toUpperCase()}
              </span>
            </div>
            <div className="absolute -bottom-0.5 -right-0.5 rounded-full bg-[#EFE1C0] p-1 shadow-sm">
              <VerifyBadgeIcon />
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[24px] font-black leading-tight sm:text-[36px]">
              {displayName}
            </h1>
            <p className="truncate text-[14px] text-white/80 sm:text-[15px]">{user?.email}</p>
            <p className="mt-1 text-[12px] text-white/70">
              Customer ID <span className="font-mono font-bold text-white">OP-{shortId}</span>
              <span aria-hidden="true"> · </span>
              Member since {memberSince}
            </p>
          </div>
        </div>

        <nav
          aria-label="Your account"
          className="mb-8 overflow-hidden rounded-[24px] border border-gray-100 bg-white shadow-sm sm:rounded-[32px]"
        >
          <ul className="divide-y divide-gray-100">
            {[
              {
                href: '#order-history',
                label: 'Orders',
                hint: count(orders, `${orderCount} placed`),
              },
              {
                href: '/profile/prescriptions',
                label: 'Prescriptions',
                hint: 'From your eye tests, and the ones you upload',
                link: true,
              },
              {
                href: '#appointments',
                label: 'Appointments',
                hint: count(appointments, `${upcomingAppts.length} upcoming`),
              },
              {
                href: '/profile/addresses',
                label: 'Addresses',
                hint: 'Where we deliver',
                link: true,
              },
              { href: '/profile/security', label: 'Security', hint: 'Password', link: true },
            ].map((row) => {
              const inner = (
                <>
                  <span className="min-w-0">
                    <span className="block text-[16px] font-semibold text-[#1a1a1a]">
                      {row.label}
                    </span>
                    <span className="block truncate text-[13px] text-gray-500">{row.hint}</span>
                  </span>
                  <RightArrowIcon />
                </>
              );
              const cls =
                'flex min-h-[60px] items-center justify-between gap-4 px-5 py-3 transition-colors hover:bg-[#fafbfc] sm:px-8';
              return (
                <li key={row.label}>
                  {row.link ? (
                    <Link href={row.href} className={cls}>
                      {inner}
                    </Link>
                  ) : (
                    <a href={row.href} className={cls}>
                      {inner}
                    </a>
                  )}
                </li>
              );
            })}
            <li>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="text-danger flex min-h-[60px] w-full items-center px-5 py-3 text-left text-[16px] font-semibold transition-colors hover:bg-[#fafbfc] disabled:opacity-60 sm:px-8"
              >
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </li>
          </ul>
        </nav>

        <ProfileDetailsForm me={me} />

        {/* Middle Section */}
        <div className="mb-8 flex flex-col gap-8 lg:flex-row">
          {/* Left — Vision Prescription Record */}
          <section
            id="prescription-record"
            aria-labelledby="rx-heading"
            className="flex flex-[2] scroll-mt-24 flex-col overflow-hidden rounded-[24px] border border-gray-100 bg-white shadow-sm sm:rounded-[32px]"
          >
            <div className="flex flex-col items-start justify-between gap-4 border-b border-gray-100 bg-[#fafbfc] p-6 sm:flex-row sm:items-center sm:p-8">
              <div className="flex items-center gap-3">
                <div className="text-brand-blue">
                  <TableIcon />
                </div>
                <h2
                  id="rx-heading"
                  className="text-[16px] font-bold uppercase tracking-wide text-[#1a1a1a]"
                >
                  Vision Prescription Record
                </h2>
              </div>
              {prescription ? (
                <div className="flex items-center gap-3">
                  <span className="text-[12px] font-medium text-gray-400">
                    Issued {formatDate(prescription.created_at)}
                  </span>
                  <span
                    className={`rounded px-2 py-1 text-[12px] font-bold uppercase tracking-wider ${
                      prescription.status === 'processed'
                        ? 'bg-green-50 text-green-600'
                        : 'bg-blue-50 text-blue-600'
                    }`}
                  >
                    {prescription.status === 'processed' ? 'Processed' : 'Pending review'}
                  </span>
                </div>
              ) : (
                <span className="text-ink-muted text-[12px] font-medium">
                  {count(prescriptions, 'No prescription on file')}
                </span>
              )}
            </div>

            {prescription ? (
              <div className="flex flex-1 flex-col p-6 sm:p-8">
                {/* An uploaded card has no measurements until an optician
                    transcribes it, so without this the panel showed a row of
                    "Not recorded" with no explanation — and uploading from the
                    empty state swapped that state (and the uploader's own
                    success message) out the moment the upload finished. */}
                {prescription.status !== 'processed' ? (
                  <p
                    role="status"
                    className="mb-4 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-[13px] font-medium text-blue-800"
                  >
                    Prescription received. An optician will review it and your measurements will
                    appear here once processed.
                  </p>
                ) : null}
                {/* One card per eye. The old layout was a metric-by-eye table,
                    which forced a 500px min-width and read as a spreadsheet;
                    an RX is naturally two small groups of three numbers. */}
                <div className="mb-4 grid gap-4 sm:grid-cols-2">
                  {RX_EYES.map((eye) => {
                    const measurements = [
                      {
                        label: 'Sphere',
                        abbr: 'SPH',
                        value: formatDioptre(prescription[`sphere_${eye.key}`]),
                      },
                      {
                        label: 'Cylinder',
                        abbr: 'CYL',
                        value: formatDioptre(prescription[`cyl_${eye.key}`]),
                      },
                      {
                        label: 'Axis',
                        abbr: 'AXIS',
                        value: formatAxis(prescription[`axis_${eye.key}`]),
                      },
                    ];
                    return (
                      <article
                        key={eye.key}
                        className="rounded-2xl border border-gray-100 bg-[#fafbfc] p-5"
                      >
                        <div className="mb-5 flex items-center justify-between">
                          <div>
                            <p className="text-brand-blue text-[13px] font-black uppercase tracking-widest">
                              {eye.abbr}
                            </p>
                            <p className="text-[12px] font-medium text-gray-400">{eye.name}</p>
                          </div>
                          <EyeGlyphIcon />
                        </div>
                        <dl className="flex flex-col gap-4">
                          {measurements.map((m) => (
                            <div key={m.abbr} className="flex items-baseline justify-between gap-4">
                              <dt className="text-[13px] font-medium text-gray-500">
                                {m.label}{' '}
                                <span className="text-[12px] uppercase tracking-wider text-gray-400">
                                  {m.abbr}
                                </span>
                              </dt>
                              <dd
                                className={
                                  m.value
                                    ? 'font-mono text-[19px] font-black tabular-nums text-[#1a1a1a]'
                                    : 'text-[16px] font-medium text-gray-500'
                                }
                              >
                                {m.value ?? (
                                  <>
                                    <span aria-hidden="true">—</span>
                                    <span className="sr-only">Not recorded</span>
                                  </>
                                )}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </article>
                    );
                  })}
                </div>

                {/* PD is a single binocular measurement, not one value per eye.
                    The old table gave it an OD and an OS cell (and tried to
                    span them with a `colspan={2}` that landed in className),
                    which is why the row always showed a stray dash. */}
                <div className="mb-6 flex items-center justify-between gap-4 rounded-2xl border border-gray-100 bg-white p-5">
                  <div>
                    <p className="text-[13px] font-medium text-gray-500">
                      Pupillary Distance{' '}
                      <span className="text-[12px] uppercase tracking-wider text-gray-400">PD</span>
                    </p>
                    <p className="text-[12px] text-gray-400">Measured across both eyes</p>
                  </div>
                  <p
                    className={
                      prescription.pd != null
                        ? 'font-mono text-[19px] font-black tabular-nums text-[#1a1a1a]'
                        : 'text-[16px] font-medium text-gray-500'
                    }
                  >
                    {prescription.pd != null ? (
                      <>
                        {Number(prescription.pd).toFixed(1)}
                        <span className="ml-1 text-[12px] font-bold uppercase text-gray-400">
                          mm
                        </span>
                      </>
                    ) : (
                      <>
                        <span aria-hidden="true">—</span>
                        <span className="sr-only">Not recorded</span>
                      </>
                    )}
                  </p>
                </div>

                <div className="mt-auto flex flex-col gap-4 border-t border-gray-100 pt-6 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    {prescription.file_url ? (
                      <>
                        <button
                          type="button"
                          onClick={handleDownloadRx}
                          disabled={rxDownloading}
                          className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-5 py-2.5 text-[13px] font-bold text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <DownloadIcon />
                          {rxDownloading ? 'Preparing…' : 'Download original'}
                        </button>
                        {rxDownloadError ? (
                          <p role="alert" className="mt-2 text-[12px] font-medium text-red-700">
                            {rxDownloadError}
                          </p>
                        ) : null}
                      </>
                    ) : (
                      <p className="text-[12px] text-gray-400">
                        Recorded by an Optex optician. Ask at any branch for a printed copy.
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col items-center">
                    <ShieldCheckIcon />
                    <span className="mt-1 text-[12px] font-bold tracking-wider text-gray-500">
                      CERTIFIED PORTAL
                    </span>
                  </div>
                </div>

                {/* Holding a record does not mean it is current — a customer
                    re-tested elsewhere needs somewhere to send the newer card,
                    and the newest upload becomes the one this panel shows. */}
                <details className="mt-6 border-t border-gray-100 pt-6">
                  <summary className="text-brand-blue focus-visible:ring-brand-blue/40 cursor-pointer text-[13px] font-bold marker:content-none focus-visible:outline-none focus-visible:ring-2">
                    Upload a newer prescription
                  </summary>
                  <div className="mt-4">
                    <PrescriptionUpload onUploaded={handleRxUploaded} compact />
                  </div>
                </details>
              </div>
            ) : prescriptions.loading ? (
              <p className="text-ink-muted p-10 text-center text-[14px]">Loading prescription…</p>
            ) : prescriptions.error ? (
              <LoadFailed
                title="We could not load your prescription"
                onRetry={prescriptions.reload}
                busy={prescriptions.busy}
              >
                {prescriptions.error}
              </LoadFailed>
            ) : (
              /* Empty state. This deliberately shows no numbers: the previous
                 version fell back to a hardcoded sample RX (-2.50 / -2.25 …)
                 that a customer could not tell apart from their own. */
              <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center sm:px-8">
                <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-blue-50">
                  <RxEmptyIcon />
                </div>
                <h3 className="mb-2 text-[18px] font-bold text-[#1a1a1a]">
                  No prescription on file yet
                </h3>
                <p className="mb-7 max-w-[380px] text-[14px] font-medium leading-relaxed text-gray-500">
                  Once an Optex optician completes your eye test, your sphere, cylinder, axis and PD
                  measurements appear here.
                </p>
                {/* Two ways in, because a customer with no record here is in
                    one of two situations: they have never been tested, or they
                    were tested elsewhere and are holding the card. The page
                    previously only served the first. */}
                <PrescriptionUpload onUploaded={handleRxUploaded} />

                <div className="mt-8 flex flex-col items-center gap-2 border-t border-gray-100 pt-6">
                  <p className="text-[13px] text-gray-500">Not been tested yet?</p>
                  <Link
                    href="/appointments"
                    className="bg-brand-blue inline-flex items-center gap-2 rounded-full px-6 py-3 text-[14px] font-bold text-white transition-colors hover:bg-[#1e2461]"
                  >
                    <CalendarPlainIcon />
                    Book an eye test
                  </Link>
                </div>
              </div>
            )}
          </section>

          {/* Right column. C15: this card promised "clinical-grade AR fitting"
              behind a button that did nothing; it now says what the site does
              and goes there. Account settings moved to the rows above. */}
          <div className="flex flex-1 flex-col">
            <div className="relative flex flex-col justify-center overflow-hidden rounded-[24px] bg-[#1a1a5c] p-6 text-white shadow-lg shadow-[#1a1a5c]/20 sm:rounded-[32px] sm:p-10">
              <div className="pointer-events-none absolute right-0 top-0 -translate-y-1/4 translate-x-1/4 transform opacity-10">
                <VirtualLensIcon />
              </div>
              <div className="relative z-10 mb-4 sm:mb-6">
                <VirtualLensIcon />
              </div>
              <h2 className="relative z-10 mb-3 text-[20px] font-bold">Try frames on</h2>
              <p className="relative z-10 mb-6 text-[14px] leading-relaxed text-indigo-100 sm:mb-8">
                See frames on your face with your camera before you visit a branch.
              </p>
              <Link
                href="/try-on"
                className="relative z-10 flex h-12 w-full items-center justify-center rounded-full bg-white text-[14px] font-bold text-[#1a1a5c] shadow-md transition-colors hover:bg-gray-50"
              >
                Open try-on
              </Link>
            </div>
          </div>
        </div>

        {/* Appointments — upcoming, then past visits */}
        <section
          id="appointments"
          aria-labelledby="appointments-heading"
          className="mb-8 scroll-mt-28 overflow-hidden rounded-[24px] border border-gray-100 bg-white shadow-sm sm:rounded-[32px]"
        >
          <div className="flex flex-col items-start justify-between gap-4 border-b border-gray-100 bg-[#fafbfc] p-6 sm:flex-row sm:items-center sm:p-8">
            <div className="flex items-center gap-3">
              <ApptNavIcon />
              <h2
                id="appointments-heading"
                className="text-[16px] font-bold uppercase tracking-wide text-[#1a1a1a]"
              >
                Appointments
              </h2>
            </div>
            <div className="flex items-center gap-4">
              <span className="text-[12px] font-bold uppercase tracking-widest text-gray-400">
                {count(appointments, `${upcomingAppts.length} upcoming`)}
              </span>
              <Link
                href="/appointments"
                className="bg-brand-blue inline-flex items-center gap-2 rounded-full px-4 py-2 text-[12px] font-bold text-white transition-colors hover:bg-[#1e2461]"
              >
                <CalendarPlainIcon />
                Book
              </Link>
            </div>
          </div>

          {appointments.loading ? (
            <div className="text-ink-muted p-10 text-center text-[14px]">Loading appointments…</div>
          ) : appointments.data === undefined ? (
            <LoadFailed
              title="We could not load your appointments"
              onRetry={appointments.reload}
              busy={appointments.busy}
            >
              {appointments.error}
            </LoadFailed>
          ) : allAppts.length === 0 ? (
            <div className="p-10 text-center">
              <p className="mb-2 text-[15px] font-medium text-gray-500">No appointments yet</p>
              <p className="text-[13px] text-gray-400">
                Book an eye test, frame fitting or consultation at any Optex branch.
              </p>
            </div>
          ) : (
            <div className="p-6 sm:p-8">
              {/* A cancel that failed still needs reporting even though the
                  list itself rendered fine. */}
              {cancelError ? (
                <p
                  role="alert"
                  className="mb-6 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-[13px] font-medium text-red-700"
                >
                  {cancelError}
                </p>
              ) : null}

              {upcomingAppts.length > 0 ? (
                <div className="mb-8">
                  <h3 className="mb-4 text-[12px] font-bold uppercase tracking-widest text-gray-400">
                    Upcoming
                  </h3>
                  <ul className="flex flex-col gap-4">
                    {upcomingAppts.map((appt) => {
                      const { day, month } = apptDayParts(appt.scheduled_at);
                      return (
                        <li
                          key={appt.id}
                          className="flex flex-col gap-4 rounded-2xl border border-gray-100 bg-[#fafbfc] p-5 sm:flex-row sm:items-center sm:gap-6"
                        >
                          <div className="bg-brand-blue flex h-[64px] w-[64px] flex-shrink-0 flex-col items-center justify-center rounded-2xl text-white">
                            <span className="text-[22px] font-black leading-none">{day}</span>
                            <span className="mt-1 text-[12px] font-bold tracking-widest">
                              {month}
                            </span>
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="mb-2 text-[16px] font-bold text-[#1a1a1a]">
                              {apptTypeLabel(appt.type)}
                            </p>
                            <div className="flex flex-col gap-2 text-[13px] font-medium text-gray-500 sm:flex-row sm:items-center sm:gap-5">
                              <span className="flex items-center gap-1.5">
                                <ClockIcon />
                                {formatApptTime(appt.scheduled_at)}
                              </span>
                              <span className="flex items-center gap-1.5">
                                <PinIcon />
                                {branchNames[appt.branch_id] ?? 'Optex branch'}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-3">
                            <span
                              className={`inline-flex items-center rounded border px-2.5 py-1 text-[12px] font-bold uppercase tracking-wider ${APPT_STATUS_STYLES[appt.status] ?? 'border-gray-200 bg-gray-50 text-gray-600'}`}
                            >
                              <span
                                className={`mr-1.5 h-1.5 w-1.5 rounded-full ${APPT_STATUS_DOTS[appt.status] ?? 'bg-gray-400'}`}
                              />
                              {statusLabel(appt.status)}
                            </span>
                            {/* SPEC-12 D: move it with the booking slot picker. */}
                            <RescheduleAppointment
                              appointment={appt}
                              onRescheduled={(updated) =>
                                appointments.setData((rows) =>
                                  rows.map((a) => (a.id === updated.id ? { ...a, ...updated } : a)),
                                )
                              }
                            />
                            <button
                              type="button"
                              onClick={() => void handleCancelAppointment(appt)}
                              disabled={cancellingId === appt.id}
                              className="whitespace-nowrap rounded-full border border-gray-200 bg-white px-4 py-2 text-[12px] font-bold uppercase tracking-wider text-gray-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {cancellingId === appt.id ? 'Cancelling…' : 'Cancel'}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : (
                <div className="mb-8 rounded-2xl border border-dashed border-gray-200 p-8 text-center">
                  <p className="mb-1 text-[14px] font-medium text-gray-500">
                    No upcoming appointments
                  </p>
                  <p className="text-[13px] text-gray-400">Your past visits are listed below.</p>
                </div>
              )}

              {pastAppts.length > 0 ? (
                <div>
                  <h3 className="mb-4 text-[12px] font-bold uppercase tracking-widest text-gray-400">
                    Visit history
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] border-collapse text-left">
                      <thead>
                        <tr className="border-b-2 border-gray-100">
                          <th className="pb-4 pr-6 text-[12px] font-bold uppercase tracking-widest text-gray-400">
                            Date
                          </th>
                          <th className="pb-4 pr-6 text-[12px] font-bold uppercase tracking-widest text-gray-400">
                            Time
                          </th>
                          <th className="pb-4 pr-6 text-[12px] font-bold uppercase tracking-widest text-gray-400">
                            Service
                          </th>
                          <th className="pb-4 pr-6 text-[12px] font-bold uppercase tracking-widest text-gray-400">
                            Branch
                          </th>
                          <th className="pb-4 text-[12px] font-bold uppercase tracking-widest text-gray-400">
                            Status
                          </th>
                        </tr>
                      </thead>
                      <tbody className="text-[14px] font-medium text-[#1a1a1a]">
                        {pastAppts.map((appt) => (
                          <tr key={appt.id} className="border-b border-gray-50 last:border-b-0">
                            <td className="py-5 pr-6 font-bold">
                              {formatApptDate(appt.scheduled_at)}
                            </td>
                            <td className="py-5 pr-6 text-gray-500">
                              {formatApptTime(appt.scheduled_at)}
                            </td>
                            <td className="py-5 pr-6 text-gray-500">{apptTypeLabel(appt.type)}</td>
                            <td className="py-5 pr-6 text-gray-500">
                              {branchNames[appt.branch_id] ?? '—'}
                            </td>
                            <td className="py-5">
                              <span
                                className={`inline-flex items-center rounded border px-2.5 py-1 text-[12px] font-bold uppercase tracking-wider ${APPT_STATUS_STYLES[appt.status] ?? 'border-gray-200 bg-gray-50 text-gray-600'}`}
                              >
                                <span
                                  className={`mr-1.5 h-1.5 w-1.5 rounded-full ${APPT_STATUS_DOTS[appt.status] ?? 'bg-gray-400'}`}
                                />
                                {statusLabel(appt.status)}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </section>

        {/* Eye-care intake records (migration 0037). Distinct from the
            Vision Prescription Record above: that is an uploaded document
            reviewed by staff, this is what the customer reported themselves
            through the /eye-care form. */}
        <section
          aria-labelledby="eye-records-heading"
          className="mb-8 overflow-hidden rounded-[24px] border border-gray-100 bg-white shadow-sm sm:rounded-[32px]"
        >
          <div className="flex flex-col items-start justify-between gap-4 border-b border-gray-100 bg-[#fafbfc] p-6 sm:flex-row sm:items-center sm:p-8">
            <h2
              id="eye-records-heading"
              className="text-[16px] font-bold uppercase tracking-wide text-[#1a1a1a]"
            >
              Eye Care Records
            </h2>
            <Link
              href="/eye-care"
              className="bg-brand-blue inline-flex items-center gap-2 rounded-full px-4 py-2 text-[12px] font-bold text-white transition-colors hover:bg-[#1e2461]"
            >
              Submit a new record
            </Link>
          </div>

          {eyeRecords.loading ? (
            <div className="text-ink-muted p-10 text-center text-[14px]">Loading eye records…</div>
          ) : eyeRecords.data === undefined ? (
            <LoadFailed
              title="We could not load your eye-care records"
              onRetry={eyeRecords.reload}
              busy={eyeRecords.busy}
            >
              {eyeRecords.error}
            </LoadFailed>
          ) : eyeRecords.data.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-[15px] text-gray-500">
                You haven’t submitted an eye-care record yet.
              </p>
              <p className="mt-1 text-[13px] text-gray-400">
                Fill one in before your next eye test and we’ll have your history ready.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-gray-100">
              {eyeRecords.data.map((r) => {
                const hasRx =
                  r.sphere_od != null ||
                  r.sphere_os != null ||
                  r.cyl_od != null ||
                  r.cyl_os != null ||
                  r.pd_od != null ||
                  r.pd_os != null;
                return (
                  <li
                    key={r.id}
                    className="flex flex-col gap-3 p-6 sm:flex-row sm:items-start sm:justify-between sm:p-8"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-[15px] font-bold text-[#1a1a1a]">{r.full_name}</span>
                        <span
                          className={`rounded px-2 py-1 text-[12px] font-bold uppercase tracking-wider ${
                            r.status === 'reviewed'
                              ? 'bg-green-50 text-green-600'
                              : r.status === 'archived'
                                ? 'bg-gray-100 text-gray-500'
                                : 'bg-blue-50 text-blue-600'
                          }`}
                        >
                          {r.status === 'reviewed'
                            ? 'Reviewed'
                            : r.status === 'archived'
                              ? 'Archived'
                              : 'Awaiting review'}
                        </span>
                      </div>
                      <p className="mt-1 text-[12px] text-gray-400">
                        Submitted {formatDate(r.created_at)}
                      </p>
                      {r.conditions?.length ? (
                        <ul className="mt-3 flex flex-wrap gap-2">
                          {r.conditions.map((c) => (
                            <li
                              key={c}
                              className="rounded-full bg-gray-100 px-3 py-1 text-[12px] text-gray-600"
                            >
                              {c}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                    <div className="shrink-0 text-left sm:text-right">
                      {hasRx ? (
                        <div className="font-mono text-[13px] tabular-nums text-[#1a1a1a]">
                          <div>
                            OD {formatDioptre(r.sphere_od)}
                            {r.cyl_od != null ? ` / ${formatDioptre(r.cyl_od)}` : ''}
                          </div>
                          <div>
                            OS {formatDioptre(r.sphere_os)}
                            {r.cyl_os != null ? ` / ${formatDioptre(r.cyl_os)}` : ''}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[12px] italic text-gray-400">
                          Testing fresh — no prescription given
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Order History Table. `id` is the anchor target for the "Order
            History" link in the Account Settings panel above — it lives on
            this page already, so that link is a scroll, not a route. */}
        <div
          id="order-history"
          className="scroll-mt-24 overflow-hidden rounded-[24px] border border-gray-100 bg-white shadow-sm sm:rounded-[32px]"
        >
          <div className="flex items-center justify-between border-b border-gray-100 bg-[#fafbfc] p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <HistoryNavIcon />
              <h2 className="text-[16px] font-bold uppercase tracking-wide text-[#1a1a1a]">
                Order History
              </h2>
            </div>
            <span className="text-[12px] font-bold uppercase tracking-widest text-gray-400">
              {count(orders, `${orderCount} ${orderCount === 1 ? 'order' : 'orders'}`)}
            </span>
          </div>

          {orders.loading ? (
            <div className="text-ink-muted p-10 text-center text-[14px]">Loading orders…</div>
          ) : orders.data === undefined ? (
            <LoadFailed
              title="We could not load your orders"
              onRetry={orders.reload}
              busy={orders.busy}
            >
              {orders.error}
            </LoadFailed>
          ) : orderRows.length === 0 ? (
            <div className="p-10 text-center">
              <p className="mb-2 text-[15px] font-medium text-gray-500">No orders yet</p>
              <p className="text-[13px] text-gray-400">
                Your order history will appear here once you place your first order.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] border-collapse text-left">
                <thead>
                  <tr className="border-b-2 border-gray-100 bg-white">
                    <th className="px-6 py-5 text-[12px] font-bold uppercase tracking-widest text-gray-400 sm:px-8">
                      Order #
                    </th>
                    <th className="px-6 py-5 text-[12px] font-bold uppercase tracking-widest text-gray-400 sm:px-8">
                      Date
                    </th>
                    <th className="px-6 py-5 text-[12px] font-bold uppercase tracking-widest text-gray-400 sm:px-8">
                      Payment
                    </th>
                    <th className="px-6 py-5 text-[12px] font-bold uppercase tracking-widest text-gray-400 sm:px-8">
                      Status
                    </th>
                    <th className="px-6 py-5 text-right text-[12px] font-bold uppercase tracking-widest text-gray-400 sm:px-8">
                      Total
                    </th>
                    <th className="px-6 py-5 text-[12px] font-bold uppercase tracking-widest text-gray-400 sm:px-8"></th>
                  </tr>
                </thead>
                <tbody className="text-[14px] font-medium text-[#1a1a1a]">
                  {orderRows.map((order) => (
                    <tr
                      key={order.id}
                      className="border-b border-gray-50 transition-colors hover:bg-gray-50"
                    >
                      <td className="px-6 py-6 font-bold sm:px-8">
                        <span className="flex items-center gap-3">
                          {/* First line's photo (`image` on GET /orders). */}
                          <Image
                            src={resolveImageUrl(order.image)}
                            alt=""
                            width={44}
                            height={44}
                            className="h-11 w-11 shrink-0 rounded-lg border border-gray-100 bg-gray-50 object-contain"
                            data-testid="order-thumbnail"
                          />
                          {order.orderNumber}
                        </span>
                      </td>
                      <td className="px-6 py-6 text-gray-500 sm:px-8">
                        {formatDate(order.createdAt)}
                      </td>
                      <td className="px-6 py-6 text-gray-500 sm:px-8">
                        {paymentMethodLabel(order.paymentMethod)}
                      </td>
                      <td className="px-6 py-6 sm:px-8">
                        <span
                          className={`inline-flex items-center rounded border px-2.5 py-1 text-[12px] font-bold uppercase tracking-wider ${STATUS_STYLES[order.status] ?? 'border-gray-200 bg-gray-50 text-gray-600'}`}
                        >
                          <span
                            className={`mr-1.5 h-1.5 w-1.5 rounded-full ${STATUS_DOTS[order.status] ?? 'bg-gray-400'}`}
                          ></span>
                          {statusLabel(order.status)}
                        </span>
                      </td>
                      <td className="px-6 py-6 text-right sm:px-8">
                        <span className="mr-1 text-[12px] font-bold uppercase text-gray-400">
                          KES
                        </span>
                        <span className="text-[16px] font-black">
                          {formatKesNumber(order.totalKes)}
                        </span>
                        {Number(order.refundedKes) > 0 && (
                          <span className="mt-1 block text-[12px] font-bold text-gray-500">
                            Refunded KES {formatKesNumber(order.refundedKes)}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-6 sm:px-8">
                        <div className="flex flex-col items-start gap-2">
                          {isPayable(order) && (
                            <Link
                              href={`/order-confirmation/${order.id}`}
                              className="bg-brand-blue hover:bg-brand-blue-deep inline-flex items-center whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-bold uppercase tracking-wider text-white transition-colors"
                            >
                              Pay now
                            </Link>
                          )}
                          <Link
                            href={`/orders/${order.id}/tracking`}
                            className="bg-brand-blue inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#1e2461]"
                          >
                            Track
                          </Link>
                          {/* SPEC-06 R1 — also reachable from order history, so a
                              customer does not have to open the order first. */}
                          {order.status !== 'cancelled' && (
                            <CancelOrder
                              orderId={order.id}
                              variant="compact"
                              onChanged={() => window.location.reload()}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {orders.data && orders.data.page < orders.data.totalPages ? (
            <div className="flex flex-col items-center gap-3 border-t border-gray-100 p-6">
              <p className="text-ink-muted text-[13px]">
                Showing {orderRows.length} of {orderCount} orders
              </p>
              {moreError ? (
                <p role="alert" className="text-danger text-[13px]">
                  {moreError}
                </p>
              ) : null}
              <button
                type="button"
                onClick={() => void loadMoreOrders()}
                disabled={loadingMore}
                className="border-brand-blue text-brand-blue rounded-full border-2 px-6 py-2.5 text-[13px] font-bold transition-colors hover:bg-blue-50 disabled:opacity-60"
              >
                {loadingMore ? 'Loading…' : 'Show more orders'}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
