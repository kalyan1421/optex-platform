'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { distanceLabel, filterBranches, formatHoursLine, sortByDistance } from '@/lib/maps';
import { bookAppointment } from '@/lib/bookings';
import { BUSINESS } from '@/lib/business';
import { KENYAN_PHONE_HINT, isKenyanPhone } from '@/lib/phone';
import { signInPath } from '@/lib/same-site-path';
import { useBranches } from '@/components/branches/useBranches';
import { useNearMe } from '@/components/branches/useNearMe';
import BranchSearchBar from '@/components/branches/BranchSearchBar';
import LoadFailed from '@/components/support/LoadFailed';
import { useAuth } from '@/context/AuthContext';
import { useHealthConsent } from '@/components/consent/useHealthConsent';
import SlotPicker, { useAvailableSlots } from '@/components/appointments/SlotPicker';
import { customerErrorMessage } from '@/lib/errors';

// ─── Icons ────────────────────────────────────────────────────────────────────

const EyeIcon = () => (
  <svg className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z"
    />
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
  </svg>
);

const GlassesIcon = () => (
  <svg className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M7 7h2a2 2 0 012 2v1a2 2 0 01-2 2H7a2 2 0 01-2-2V9a2 2 0 012-2zm8 0h2a2 2 0 012 2v1a2 2 0 01-2 2h-2a2 2 0 01-2-2V9a2 2 0 012-2zm-4 2h.01"
    />
  </svg>
);

const ConsultIcon = () => (
  <svg className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z"
    />
  </svg>
);

const MapPinIcon = () => (
  <svg
    className="h-4 w-4 flex-shrink-0 text-gray-400"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
    />
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
  </svg>
);

const PhoneIcon = () => (
  <svg
    className="h-4 w-4 flex-shrink-0 text-gray-400"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.948V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"
    />
  </svg>
);

const ClockIcon = () => (
  <svg
    className="h-4 w-4 flex-shrink-0 text-gray-400"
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

const CheckCircleIcon = () => (
  <svg
    className="h-20 w-20 text-green-500"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
    />
  </svg>
);

const HomeIcon = () => (
  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
    />
  </svg>
);

const RefreshIcon = () => (
  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
    />
  </svg>
);

// ─── Constants ────────────────────────────────────────────────────────────────

const APPT_TYPES = [
  {
    value: 'eye_test',
    label: 'Eye Test',
    desc: 'Comprehensive vision examination',
    Icon: EyeIcon,
  },
  {
    value: 'frame_fitting',
    label: 'Frame Fitting',
    desc: 'Find your perfect frame fit',
    Icon: GlassesIcon,
  },
  {
    value: 'consultation',
    label: 'Consultation',
    desc: 'Expert optical advice & guidance',
    Icon: ConsultIcon,
  },
];

function formatApptDate(dateStr, timeStr) {
  if (!dateStr || !timeStr) return '';
  return formatInstant(new Date(`${dateStr}T${timeStr}:00+03:00`));
}

function formatInstant(instant) {
  return new Intl.DateTimeFormat('en-KE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Nairobi',
  }).format(instant);
}

// ─── Progress Indicator ───────────────────────────────────────────────────────

function ProgressBar({ step }) {
  const steps = ['Branch', 'Details', 'Your Info'];
  return (
    <div className="mb-8 flex items-center gap-0 sm:mb-10">
      {steps.map((label, i) => {
        const num = i + 1;
        const active = step === num;
        const done = step > num;
        return (
          <React.Fragment key={num}>
            <div className="flex flex-col items-center gap-1.5">
              <div
                className={`flex h-9 w-9 items-center justify-center rounded-full text-[13px] font-bold transition-colors ${done ? 'bg-green-500 text-white' : active ? 'bg-brand-blue text-white' : 'border border-gray-200 bg-gray-100 text-gray-400'}`}
              >
                {done ? (
                  <svg
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
                  num
                )}
              </div>
              <span
                className={`text-[12px] font-bold uppercase tracking-wider ${active ? 'text-brand-blue' : done ? 'text-green-600' : 'text-gray-400'}`}
              >
                {label}
              </span>
            </div>
            {i < steps.length - 1 && (
              <div
                className={`mx-2 mb-4 h-0.5 flex-1 rounded transition-colors ${done ? 'bg-green-400' : 'bg-gray-200'}`}
              />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}

// ─── Branch Hours display ─────────────────────────────────────────────────────

function BranchHoursSummary({ hours }) {
  // The shared one-line week (lib/maps.js), so booking and the branch
  // locator print hours the same way; it always names Sunday (the app's
  // booking cards do too, clinic_branch.dart `hoursSummary`).
  const line = formatHoursLine(hours);
  if (!line) return <span className="text-gray-500">Hours not listed</span>;
  return <span>{line}</span>;
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function Page() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { ensureConsent, consentDialog } = useHealthConsent();

  // R5 follow-ups (0082/0083): consultation type and optional optometrist.
  const [consultationTypes, setConsultationTypes] = useState([]);
  const [consultationTypeId, setConsultationTypeId] = useState('');
  const [optometrists, setOptometrists] = useState([]);
  const [optometristId, setOptometristId] = useState('');

  const [step, setStep] = useState(1);
  const {
    branches,
    loading: branchLoading,
    failed: branchesFailed,
    reload: reloadBranches,
  } = useBranches();
  const [branchQuery, setBranchQuery] = useState('');
  const nearMe = useNearMe();
  const [selectedBranch, setSelectedBranch] = useState(null);
  // R10: step 1 narrows 28 branches by name or town, or nearest first.
  const visibleBranches = sortByDistance(filterBranches(branches, branchQuery), nearMe.position);

  // Step 2
  const [apptType, setApptType] = useState('eye_test');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [stepNotes, setStepNotes] = useState('');

  // Real availability for the selected branch + date, from the API (shared
  // with the profile's Reschedule dialog).
  const availability = useAvailableSlots({
    branchId: selectedBranch?.id,
    date,
    optometristId,
  });
  const { slots, loading: slotsLoading } = availability;

  // Step 3
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // Success
  const [success, setSuccess] = useState(false);
  const [bookedData, setBookedData] = useState(null);

  // A booking whose answer was lost: looked up before anything is sent again.
  const unsure = useRef(null);

  // "Book eye test" on the branch locator links to /appointments?branch=<id>;
  // preselect that branch when it is listed.
  const preselected = useRef(false);
  useEffect(() => {
    if (preselected.current || branches.length === 0) return;
    preselected.current = true;
    const wanted = new URLSearchParams(window.location.search).get('branch');
    const match = wanted ? branches.find((b) => b.id === wanted) : null;
    if (match) {
      setSelectedBranch(match);
      setStep(2);
    }
  }, [branches]);

  // Bookings require an account — `POST /appointments` rejects an anonymous
  // caller with a 401. Send the customer to sign in on arrival rather than
  // after they have picked a branch, a date, a slot and filled in their
  // details, which is what the submit-time check used to do. Matches
  // /checkout, which has always redirected on mount.
  //
  // Guarded on `authLoading`: `user` is undefined while the session resolves,
  // and redirecting then would bounce signed-in customers too (the H-3 fix on
  // checkout was exactly this bug).
  useEffect(() => {
    if (!authLoading && user === null) {
      // With the query, so `?branch=` survives signing in.
      router.replace(signInPath(window.location.pathname + window.location.search));
    }
  }, [authLoading, user, router]);

  // Active consultation types (best-effort: an older API has none).
  useEffect(() => {
    api.bookingOptions
      .consultationTypes()
      .then((types) => {
        setConsultationTypes(types);
        if (types.length > 0) setConsultationTypeId((cur) => cur || types[0].id);
      })
      .catch(() => setConsultationTypes([]));
  }, []);

  // The selected branch's optometrists, for the optional choice.
  useEffect(() => {
    setOptometristId('');
    if (!selectedBranch) {
      setOptometrists([]);
      return;
    }
    let cancelled = false;
    api.bookingOptions
      .optometrists(selectedBranch.id)
      .then((list) => {
        if (!cancelled) setOptometrists(list);
      })
      .catch(() => {
        if (!cancelled) setOptometrists([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedBranch]);

  // Pre-fill contact details from the caller's own profile (best-effort).
  useEffect(() => {
    if (!user) return;
    void (async () => {
      try {
        const me = await api.account.me();
        // Never over something the customer has typed while this was loading.
        setContactName((typed) => typed || me.full_name || '');
        setContactPhone((typed) => typed || me.phone || '');
      } catch (_) {
        /* pre-fill is best-effort — never block the booking flow */
      }
    })();
  }, [user]);

  /**
   * Keep the chosen time only while it is still offered, so the customer
   * cannot submit a time that has gone (or a time from another date).
   */
  useEffect(() => {
    if (!selectedBranch || !date) {
      setTime('');
      return;
    }
    if (!slotsLoading) setTime((current) => (slots.includes(current) ? current : ''));
  }, [selectedBranch, date, slots, slotsLoading]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!selectedBranch || submitting) return;

    // An account is required to book (client decision B4). The mount-time
    // effect above is the real gate; this remains as a backstop for the
    // session expiring while the form is open, which would otherwise surface
    // as a raw 401 on submit.
    if (!user) {
      router.push(signInPath('/appointments'));
      return;
    }

    if (!contactName.trim() || !contactPhone.trim()) {
      setSubmitError('Please enter your name and phone number.');
      return;
    }
    if (!isKenyanPhone(contactPhone)) {
      setSubmitError(KENYAN_PHONE_HINT);
      return;
    }
    if (!date) {
      setSubmitError('Please select a date in Step 2.');
      return;
    }
    if (!time) {
      setSubmitError('Please select an available time in Step 2.');
      return;
    }

    // Busy from the first tap: the consent check asks the server too.
    setSubmitting(true);
    setSubmitError('');

    try {
      // Health-data consent, once per consent version (0084).
      if (!(await ensureConsent())) {
        setSubmitError('Please accept the health-data consent to book an eye appointment.');
        return;
      }

      // The API resolves the customer from the JWT and validates the slot
      // against branch opening hours, the slot grid, and existing bookings.
      // Contact details are collected for the branch's benefit and appended
      // to the note — the booking itself is owned by the authenticated user.
      const allNotes =
        [`Contact: ${contactName.trim()} (${contactPhone.trim()})`, stepNotes, notes]
          .filter(Boolean)
          .join(' | ') || undefined;

      const booked = await bookAppointment(
        {
          branchId: selectedBranch.id,
          date,
          time,
          type: apptType,
          notes: allNotes,
          // Only sent when the customer actually had a choice (or the one type exists).
          ...(consultationTypeId ? { consultationTypeId } : {}),
          ...(optometristId ? { optometristId } : {}),
        },
        unsure,
      );

      // From the booking itself: after a lost answer it can be the one from an
      // earlier try, and the form may have been changed since.
      setBookedData({
        branchName: branches.find((b) => b.id === booked.branch_id)?.name ?? selectedBranch.name,
        type: APPT_TYPES.find((t) => t.value === booked.type)?.label ?? booked.type,
        datetime: formatInstant(new Date(booked.scheduled_at)),
        payment: paymentLine,
      });
      setSuccess(true);
    } catch (err) {
      console.error('appointment booking failed:', err);
      // The API returns a specific, user-safe reason for the cases customers
      // actually hit — slot taken, branch closed, time not on the grid.
      // Surface it rather than a generic failure, and refresh availability so
      // the customer sees the current picture.
      setSubmitError(
        err?.code === 'NO_OPTOMETRIST_AVAILABLE'
          ? `${err.message} Please pick another time${optometristId ? ' or choose "Any available"' : ''}.`
          : customerErrorMessage(err, 'Your appointment was not booked. Please try again.'),
      );
      // The effect above clears the time if it is no longer offered. Not while
      // we do not know the outcome: the time may be gone because it is theirs.
      if (!unsure.current) void availability.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  function resetWizard() {
    setStep(1);
    setSelectedBranch(null);
    setApptType('eye_test');
    setOptometristId('');
    setDate('');
    setTime('');
    setStepNotes('');
    setNotes('');
    setSubmitError('');
    setSuccess(false);
    setBookedData(null);
  }

  // ── Success screen ────────────────────────────────────────────────────────
  // The eye test is not free: it is paid at the branch on the day (owner,
  // 2026-12-10). The amount shows only once admin has set a fee above zero.
  const chosenType =
    consultationTypes.find((t) => t.id === consultationTypeId) ?? consultationTypes[0];
  const chosenFee = Number(chosenType?.fee_kes) > 0 ? Number(chosenType.fee_kes) : null;
  // Only the eye test is known to cost something; nothing says what a fitting
  // or a consultation costs, so those promise neither a price nor "free".
  const isEyeTest = apptType === 'eye_test';
  const paymentLine = !isEyeTest
    ? 'Nothing now. Any charge is paid at the branch'
    : chosenFee
      ? `KES ${chosenFee.toLocaleString('en-KE')}, paid at the branch`
      : 'Paid at the branch';

  if (success && bookedData) {
    return (
      <div className="min-h-screen bg-[#f4f6f8] pb-16 pt-8 sm:pb-24 sm:pt-12">
        <div className="site-container mx-auto max-w-lg px-4">
          <div className="rounded-[24px] border border-gray-100 bg-white p-8 text-center shadow-sm sm:rounded-[32px] sm:p-12">
            <div className="mb-4 flex justify-center">
              <CheckCircleIcon />
            </div>
            <h1 className="text-brand-blue mb-2 text-[28px] font-black leading-tight sm:text-[34px]">
              Appointment Requested!
            </h1>
            <p className="mb-8 text-[14px] text-gray-500">We'll confirm via SMS within 2 hours.</p>

            <div className="mb-8 space-y-3 rounded-2xl border border-gray-100 bg-[#f8fafc] p-5 text-left">
              <div className="flex items-start gap-3">
                <MapPinIcon />
                <div>
                  <p className="mb-0.5 text-[12px] font-bold uppercase tracking-widest text-gray-400">
                    Branch
                  </p>
                  <p className="text-brand-blue text-[14px] font-bold">{bookedData.branchName}</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ClockIcon />
                <div>
                  <p className="mb-0.5 text-[12px] font-bold uppercase tracking-widest text-gray-400">
                    Type
                  </p>
                  <p className="text-brand-blue text-[14px] font-bold">{bookedData.type}</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ClockIcon />
                <div>
                  <p className="mb-0.5 text-[12px] font-bold uppercase tracking-widest text-gray-400">
                    Date & Time
                  </p>
                  <p className="text-brand-blue text-[14px] font-bold">{bookedData.datetime}</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ClockIcon />
                <div>
                  <p className="mb-0.5 text-[12px] font-bold uppercase tracking-widest text-gray-400">
                    Payment
                  </p>
                  <p className="text-brand-blue text-[14px] font-bold">{bookedData.payment}</p>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <button
                onClick={resetWizard}
                className="border-brand-blue text-brand-blue flex flex-1 items-center justify-center gap-2 rounded-full border-2 py-4 text-[14px] font-bold transition-colors hover:bg-blue-50"
              >
                <RefreshIcon />
                Book Another
              </button>
              <button
                onClick={() => router.push('/')}
                className="bg-brand-blue flex flex-1 items-center justify-center gap-2 rounded-full py-4 text-[14px] font-bold text-white transition-colors hover:bg-blue-900"
              >
                <HomeIcon />
                Go Home
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── Main wizard ───────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[#f4f6f8] pb-16 pt-8 sm:pb-24 sm:pt-12">
      {consentDialog}
      <div className="site-container mx-auto max-w-2xl px-4">
        {/* Page header */}
        <div className="mb-8 text-center sm:mb-10">
          <h1 className="text-brand-blue mb-1 text-[28px] font-black leading-tight sm:text-[36px]">
            Book an Appointment
          </h1>
          <p className="text-[14px] font-medium text-gray-500 sm:text-[15px]">
            {step === 1
              ? 'Select your preferred Optex branch'
              : step === 2
                ? 'Choose your appointment type and time'
                : 'Enter your contact details to confirm'}
          </p>
        </div>

        {/* Progress bar */}
        <ProgressBar step={step} />

        {/* ── Step 1: Choose Branch ── */}
        {step === 1 && (
          <div>
            {branchLoading ? (
              <div className="flex items-center justify-center py-16">
                <svg
                  className="text-brand-blue h-10 w-10 animate-spin"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                  />
                </svg>
              </div>
            ) : branches.length === 0 && branchesFailed ? (
              <div className="rounded-[24px] border border-gray-100 bg-white shadow-sm sm:rounded-[32px]">
                <LoadFailed title="We could not load our branches" onRetry={reloadBranches}>
                  Please check your connection and try again, or call us on{' '}
                  <a href={BUSINESS.phoneHref} className="text-brand-blue font-semibold underline">
                    {BUSINESS.phone}
                  </a>{' '}
                  to book.
                </LoadFailed>
              </div>
            ) : branches.length === 0 ? (
              <div className="rounded-[24px] border border-gray-100 bg-white p-10 text-center shadow-sm sm:rounded-[32px]">
                <p className="mb-2 text-[15px] font-medium text-gray-600">
                  No branch is taking online bookings right now
                </p>
                <p className="text-ink-muted text-[14px]">
                  Please call us on{' '}
                  <a href={BUSINESS.phoneHref} className="text-brand-blue font-semibold underline">
                    {BUSINESS.phone}
                  </a>{' '}
                  to book.
                </p>
              </div>
            ) : (
              <>
                <BranchSearchBar
                  query={branchQuery}
                  onQuery={setBranchQuery}
                  nearMe={nearMe}
                  count={visibleBranches.length}
                  className="mb-5"
                />
                {visibleBranches.length === 0 && (
                  <p className="rounded-2xl border border-dashed border-gray-200 bg-white px-6 py-10 text-center text-[14px] text-gray-600">
                    No branch matches that search. Try a town such as Nairobi or Kisii.
                  </p>
                )}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {visibleBranches.map((branch) => {
                    const isSelected = selectedBranch?.id === branch.id;
                    const away = distanceLabel(nearMe.position, branch);
                    return (
                      <button
                        key={branch.id}
                        type="button"
                        data-testid="booking-branch"
                        onClick={() => {
                          setSelectedBranch(branch);
                          setStep(2);
                        }}
                        className={`rounded-2xl border-2 bg-white p-5 text-left shadow-sm transition-all hover:shadow-md sm:p-6 ${
                          isSelected
                            ? 'border-brand-blue shadow-[0_0_0_3px_rgba(46,49,146,0.12)]'
                            : 'hover:border-brand-blue/40 border-gray-100'
                        }`}
                      >
                        {/* Branch name */}
                        <div className="mb-3 flex items-start justify-between">
                          <h3 className="text-brand-blue pr-2 text-[16px] font-black leading-tight">
                            {branch.name}
                          </h3>
                          {isSelected && (
                            <div className="bg-brand-blue flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full">
                              <svg
                                className="h-3 w-3 text-white"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="3"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  d="M5 13l4 4L19 7"
                                />
                              </svg>
                            </div>
                          )}
                        </div>

                        {/* Address */}
                        {branch.address && (
                          <div className="mb-2 flex items-start gap-2">
                            <MapPinIcon />
                            <span className="text-[13px] leading-snug text-gray-600">
                              {branch.address}
                            </span>
                          </div>
                        )}

                        {/* Phone */}
                        {branch.phone && (
                          <div className="mb-2 flex items-center gap-2">
                            <PhoneIcon />
                            <span className="text-[13px] text-gray-600">{branch.phone}</span>
                          </div>
                        )}

                        {/* Hours */}
                        {branch.hours && (
                          <div className="flex items-center gap-2">
                            <ClockIcon />
                            <span className="text-[12px] text-gray-500">
                              <BranchHoursSummary hours={branch.hours} />
                            </span>
                          </div>
                        )}
                        {away && (
                          <p className="text-brand-blue mt-2 text-[12px] font-semibold">{away}</p>
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* ── Step 2: Appointment Details ── */}
        {step === 2 && (
          <div className="rounded-[24px] border border-gray-100 bg-white p-6 shadow-sm sm:rounded-[32px] sm:p-10">
            {/* Selected branch summary */}
            {selectedBranch && (
              <div className="mb-6 flex items-center gap-3 rounded-2xl border border-blue-100 bg-blue-50/60 px-4 py-3">
                <MapPinIcon />
                <div>
                  <p className="text-[12px] font-bold uppercase tracking-widest text-gray-400">
                    Selected Branch
                  </p>
                  <p className="text-brand-blue text-[14px] font-bold">{selectedBranch.name}</p>
                </div>
                <button
                  onClick={() => setStep(1)}
                  className="text-brand-blue ml-auto text-[12px] font-bold hover:underline"
                >
                  Change
                </button>
              </div>
            )}

            {/* Appointment type */}
            <div className="mb-6">
              <p className="text-brand-blue mb-3 block text-[13px] font-bold uppercase tracking-widest">
                Appointment Type
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {APPT_TYPES.map(({ value, label, desc, Icon }) => {
                  const active = apptType === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setApptType(value)}
                      className={`flex flex-col items-center gap-3 rounded-2xl border-2 p-5 text-center transition-all ${
                        active
                          ? 'border-brand-blue bg-blue-50/40 shadow-[0_0_0_3px_rgba(46,49,146,0.10)]'
                          : 'hover:border-brand-blue/40 border-gray-200 bg-white'
                      }`}
                    >
                      <span className={active ? 'text-brand-blue' : 'text-gray-400'}>
                        <Icon />
                      </span>
                      <div>
                        <p
                          className={`text-[14px] font-bold ${active ? 'text-brand-blue' : 'text-gray-700'}`}
                        >
                          {label}
                        </p>
                        <p className="mt-0.5 text-[12px] leading-snug text-gray-400">{desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Consultation type (only when there is a real choice) and optometrist */}
            {(consultationTypes.length > 1 || optometrists.length > 0) && (
              <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                {consultationTypes.length > 1 && (
                  <div>
                    <label
                      htmlFor="consultation-type"
                      className="text-brand-blue mb-1.5 block text-[13px] font-medium"
                    >
                      Consultation
                    </label>
                    <select
                      id="consultation-type"
                      value={consultationTypeId}
                      onChange={(e) => setConsultationTypeId(e.target.value)}
                      className="focus:border-brand-blue w-full rounded-xl border border-transparent bg-[#f3f4f6] px-4 py-3 text-[14px] text-gray-800 outline-none transition-colors focus:bg-white"
                    >
                      {consultationTypes.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} · {t.duration_minutes} min
                          {Number(t.fee_kes) > 0
                            ? ` · KES ${Number(t.fee_kes).toLocaleString('en-KE')}`
                            : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {optometrists.length > 0 && (
                  <div>
                    <label
                      htmlFor="optometrist"
                      className="text-brand-blue mb-1.5 block text-[13px] font-medium"
                    >
                      Optometrist
                    </label>
                    <select
                      id="optometrist"
                      value={optometristId}
                      onChange={(e) => setOptometristId(e.target.value)}
                      className="focus:border-brand-blue w-full rounded-xl border border-transparent bg-[#f3f4f6] px-4 py-3 text-[14px] text-gray-800 outline-none transition-colors focus:bg-white"
                    >
                      <option value="">Any available</option>
                      {optometrists.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            {/* Date and time */}
            <div className="mb-6">
              <SlotPicker
                idPrefix="appointment"
                date={date}
                onDateChange={(next) => {
                  setDate(next);
                  setTime('');
                }}
                time={time}
                onTimeChange={setTime}
                availability={availability}
              />
            </div>

            {/* Notes */}
            <div className="mb-8">
              <label
                htmlFor="appointment-step-notes"
                className="text-brand-blue mb-1.5 block text-[13px] font-medium"
              >
                Notes <span className="font-normal text-gray-400">(optional)</span>
              </label>
              <textarea
                id="appointment-step-notes"
                rows={3}
                placeholder="Any specific concerns or requests…"
                value={stepNotes}
                onChange={(e) => setStepNotes(e.target.value)}
                className="focus:border-brand-blue w-full resize-none rounded-xl border border-transparent bg-[#f3f4f6] px-4 py-3 text-[14px] text-gray-800 outline-none transition-colors placeholder:text-gray-400 focus:bg-white"
              />
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="rounded-full border border-gray-200 bg-white px-6 py-3.5 text-[14px] font-bold text-gray-600 transition-colors hover:bg-gray-50"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!date || !time) {
                    return;
                  }
                  setStep(3);
                }}
                disabled={!date || !time}
                className="rounded-full bg-[#111827] px-8 py-3.5 text-[14px] font-bold text-white transition-colors hover:bg-black disabled:cursor-not-allowed disabled:opacity-50"
              >
                Continue to Your Details
              </button>
            </div>
            {!date && (
              <p className="mt-3 text-[12px] font-medium text-red-500">
                Please select a date to continue.
              </p>
            )}
            {date && !time && !slotsLoading && slots.length > 0 && (
              <p className="mt-3 text-[12px] font-medium text-red-500">
                Please select an available time to continue.
              </p>
            )}
          </div>
        )}

        {/* ── Step 3: Your Details ── */}
        {step === 3 && (
          <div className="rounded-[24px] border border-gray-100 bg-white p-6 shadow-sm sm:rounded-[32px] sm:p-10">
            {/* Summary pills */}
            <div className="mb-6 flex flex-wrap gap-2">
              {selectedBranch && (
                <span className="text-brand-blue inline-flex items-center gap-1.5 rounded-full border border-blue-100 bg-blue-50 px-3 py-1.5 text-[12px] font-bold">
                  <MapPinIcon />
                  {selectedBranch.name}
                </span>
              )}
              <span className="text-brand-blue inline-flex items-center gap-1.5 rounded-full border border-blue-100 bg-blue-50 px-3 py-1.5 text-[12px] font-bold">
                {APPT_TYPES.find((t) => t.value === apptType)?.label}
              </span>
              {date && time && (
                <span className="text-brand-blue inline-flex items-center gap-1.5 rounded-full border border-blue-100 bg-blue-50 px-3 py-1.5 text-[12px] font-bold">
                  <ClockIcon />
                  {formatApptDate(date, time)}
                </span>
              )}
            </div>

            <form onSubmit={handleSubmit}>
              <div className="mb-4 sm:mb-6">
                <label
                  htmlFor="appointment-contact-name"
                  className="text-brand-blue mb-1.5 block text-[13px] font-medium"
                >
                  Contact Name <span className="text-red-500">*</span>
                </label>
                <input
                  id="appointment-contact-name"
                  type="text"
                  required
                  placeholder="Jane Mwangi"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="focus:border-brand-blue w-full rounded-xl border border-transparent bg-[#f3f4f6] px-4 py-3 text-[14px] text-gray-800 outline-none transition-colors placeholder:text-gray-400 focus:bg-white"
                />
              </div>

              <div className="mb-4 sm:mb-6">
                <label
                  htmlFor="appointment-contact-phone"
                  className="text-brand-blue mb-1.5 block text-[13px] font-medium"
                >
                  Contact Phone <span className="text-red-500">*</span>
                </label>
                <input
                  id="appointment-contact-phone"
                  type="tel"
                  required
                  placeholder="07XXXXXXXX"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="focus:border-brand-blue w-full rounded-xl border border-transparent bg-[#f3f4f6] px-4 py-3 text-[14px] text-gray-800 outline-none transition-colors placeholder:text-gray-400 focus:bg-white"
                />
                <p className="mt-1.5 text-[12px] text-gray-400">
                  Kenyan format: 07XXXXXXXX or +2547XXXXXXXX
                </p>
              </div>

              <div className="mb-8">
                <label
                  htmlFor="appointment-notes"
                  className="text-brand-blue mb-1.5 block text-[13px] font-medium"
                >
                  Additional Notes <span className="font-normal text-gray-400">(optional)</span>
                </label>
                <textarea
                  id="appointment-notes"
                  rows={3}
                  placeholder="Any additional information for the branch…"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="focus:border-brand-blue w-full resize-none rounded-xl border border-transparent bg-[#f3f4f6] px-4 py-3 text-[14px] text-gray-800 outline-none transition-colors placeholder:text-gray-400 focus:bg-white"
                />
              </div>

              <p className="mb-6 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-[13px] font-medium text-gray-700">
                {isEyeTest ? (
                  <>
                    Nothing to pay now. The eye test is not free:{' '}
                    {chosenFee ? `it is ${paymentLine}` : 'it is paid at the branch'} on the day of
                    your visit.
                  </>
                ) : (
                  'Nothing to pay now. Any charge is paid at the branch on the day of your visit.'
                )}
              </p>

              {/* F-16: role="alert" so the failure is ANNOUNCED, not just shown.
                  Booking refusals are often about a slot someone else just took,
                  which the customer has to hear in order to pick another. */}
              {submitError && (
                <div
                  role="alert"
                  className="mb-5 rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-[14px] font-medium text-red-600"
                >
                  {submitError}
                </div>
              )}

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  disabled={submitting}
                  className="rounded-full border border-gray-200 bg-white px-6 py-3.5 text-[14px] font-bold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-60"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="bg-brand-blue hover:bg-brand-blue-deep flex items-center justify-center gap-2 rounded-full px-8 py-3.5 text-[14px] font-bold text-white shadow-lg transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="4"
                        />
                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                        />
                      </svg>
                      Booking…
                    </>
                  ) : (
                    <>
                      Book Appointment
                      <svg
                        className="h-4 w-4"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        viewBox="0 0 24 24"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                      </svg>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
