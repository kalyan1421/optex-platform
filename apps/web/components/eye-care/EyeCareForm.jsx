'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import {
  formatSlotLabel,
  todayString,
  useAvailableSlots,
} from '@/components/appointments/SlotPicker';
import { useBranches } from '@/components/branches/useBranches';
import { useHealthConsent } from '@/components/consent/useHealthConsent';
import { bookAppointment } from '@/lib/bookings';
import { customerErrorMessage } from '@/lib/errors';
import { saveEyeCareDraft, takeEyeCareDraft } from '@/lib/eye-care-draft';
import { useTypedEarly } from '@/lib/use-typed-early';
import { KENYAN_PHONE_HINT, isKenyanPhone } from '@/lib/phone';
import { readRxNumber } from '@/lib/rx-number';
import { signInPath } from '@/lib/same-site-path';

/**
 * The eye-record intake form.
 *
 * This was previously ~340 lines of markup inside the Server Component page:
 * no `<form>`, no state, no handler, and a "Submit my eye record" button that
 * did nothing at all. Every input was uncontrolled and the whole thing was a
 * static mockup of the working flow at /appointments.
 *
 * It now books a real `eye_test` appointment through `POST /appointments`.
 * Two consequences of that contract are worth knowing:
 *
 *   1. The endpoint requires a `branchId` and resolves the caller to their
 *      `customers` row, so this form needs a branch picker and a signed-in
 *      user. Both are handled below.
 *   2. `notes` is the only free-text field on the appointment. The clinical
 *      answers (history + prescription) are serialized into it so nothing the
 *      customer typed is silently dropped. That is a stopgap: a real
 *      `eye_records` table is backend work, and until it exists these values
 *      are not queryable — see the note in the page's docblock.
 *
 * Times come from `GET /appointments/slots` rather than a free-text `<input
 * type="time">`. The old field let a customer pick 03:00 on a closed Sunday.
 */

const CONDITIONS = [
  'Diabetes',
  'Glaucoma',
  'Cataracts',
  'Previous eye surgery',
  'Family history of eye disease',
  'Currently wear glasses',
  'Currently wear contact lenses',
  'None of the above',
];

const NONE = 'None of the above';

/** SPH/CYL/AXIS/ADD/PD, in the order the printed prescription card uses. */
const RX_COLUMNS = [
  { key: 'sph', label: 'SPH', placeholder: '0.00' },
  { key: 'cyl', label: 'CYL', placeholder: '0.00' },
  { key: 'axis', label: 'AXIS', placeholder: '0' },
  { key: 'add', label: 'ADD', placeholder: '0.00' },
  { key: 'pd', label: 'PD (MM)', placeholder: '32' },
];

const RX_EYES = [
  { key: 'od', label: 'Right (OD)' },
  { key: 'os', label: 'Left (OS)' },
];

const emptyRx = () => ({
  od: { sph: '', cyl: '', axis: '', add: '', pd: '' },
  os: { sph: '', cyl: '', axis: '', add: '', pd: '' },
});

/** `{ id, label, column, eye }` of every box of the prescription table. */
const RX_CELLS = RX_EYES.flatMap((eye) =>
  RX_COLUMNS.map((column) => ({
    id: `rx-${eye.key}-${column.key}`,
    label: `${eye.label} ${column.label}`,
    placeholder: column.placeholder,
    eye: eye.key,
    column: column.key,
  })),
);

/** Validation keys in visual order, so errors focus top-down. */
const FIELD_ORDER = ['fullName', 'age', 'phone', 'email', 'rx', 'branchId', 'date', 'time'];

const FIELD_IDS = {
  fullName: 'eye-full-name',
  age: 'eye-age',
  phone: 'eye-phone',
  email: 'eye-email',
  branchId: 'eye-branch',
  date: 'eye-date',
  time: 'eye-time',
};

const FIELD =
  'font-inter h-[44px] w-full rounded-[14px] border-[0.8px] border-[#E5E7EB] px-[16px] py-[12px] text-[16px] font-normal transition-colors focus:border-brand-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue/40';
const LABEL = 'font-poppins text-[14px] font-semibold leading-[21px] text-[#0F0F0F]';

function StepHeader({ number, title, subtitle }) {
  return (
    <div className="flex items-center gap-[12px]">
      <div className="border-brand-blue bg-brand-blue flex h-[52px] w-[52px] flex-shrink-0 items-center justify-center rounded-[26px] border-[2px]">
        <span className="font-outfit text-center text-[18px] font-extrabold leading-[100%] text-white">
          {number}
        </span>
      </div>
      <div className="flex flex-col justify-center gap-[2px]">
        <span className="font-poppins text-[16px] font-semibold leading-[21px] text-[#0F0F0F]">
          {title}
        </span>
        <span className="font-poppins text-[12px] font-normal leading-[21px] text-[#898989]">
          {subtitle}
        </span>
      </div>
    </div>
  );
}

/** Inline error text, tied to its field by id so screen readers announce it. */
function FieldError({ id, children }) {
  if (!children) return null;
  return (
    <p id={id} className="font-inter text-[13px] leading-[18px] text-[#B51A13]">
      {children}
    </p>
  );
}

/**
 * Map the form state onto `POST /eye-records`.
 *
 * Blank prescription cells are omitted rather than sent as 0 — the form
 * explicitly invites the customer to leave them empty and be tested fresh, and
 * a stored 0.00 would be indistinguishable from a real plano reading.
 */
function buildEyeRecord(
  { fullName, age, phone, email, gender, conditions, historyNotes, rx },
  appointmentId,
) {
  const body = {
    appointmentId,
    fullName: fullName.trim(),
    phone: phone.trim(),
    conditions,
  };
  const maybe = {
    age: age.trim() ? Number(age) : undefined,
    email: email.trim() || undefined,
    gender: gender || undefined,
    historyNotes: historyNotes.trim() || undefined,
    sphereOd: readRxNumber('sph', rx.od.sph),
    sphereOs: readRxNumber('sph', rx.os.sph),
    cylOd: readRxNumber('cyl', rx.od.cyl),
    cylOs: readRxNumber('cyl', rx.os.cyl),
    axisOd: readRxNumber('axis', rx.od.axis),
    axisOs: readRxNumber('axis', rx.os.axis),
    addOd: readRxNumber('add', rx.od.add),
    addOs: readRxNumber('add', rx.os.add),
    pdOd: readRxNumber('pd', rx.od.pd),
    pdOs: readRxNumber('pd', rx.os.pd),
  };
  for (const [k, v] of Object.entries(maybe)) {
    if (v !== undefined) body[k] = v;
  }
  return body;
}

export default function EyeCareForm() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { ensureConsent, consentDialog } = useHealthConsent();

  const [fullName, setFullName] = useState('');
  const [age, setAge] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [gender, setGender] = useState('');
  const [conditions, setConditions] = useState([]);
  const [historyNotes, setHistoryNotes] = useState('');
  const [rx, setRx] = useState(emptyRx);

  const {
    branches,
    loading: branchesLoading,
    failed: branchesFailed,
    reload: reloadBranches,
  } = useBranches();
  const [branchId, setBranchId] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');

  // Real availability, so a customer cannot request a slot that is already
  // taken or outside opening hours.
  const {
    slots,
    loading: slotsLoading,
    error: slotsError,
    closedReason,
    refresh: refreshSlots,
  } = useAvailableSlots({ branchId, date });

  const [errors, setErrors] = useState({});
  const [focusTarget, setFocusTarget] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [booked, setBooked] = useState(null);
  const [restored, setRestored] = useState(false);
  // A booking whose answer was lost: looked up before anything is sent again.
  const unsure = useRef(null);

  useTypedEarly({
    'eye-full-name': setFullName,
    'eye-age': setAge,
    'eye-phone': setPhone,
    'eye-email': setEmail,
    'eye-history-notes': setHistoryNotes,
  });

  // Prefill from the signed-in profile so a returning customer is not retyping
  // what we already hold.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    api.account
      .me()
      .then((me) => {
        if (cancelled || !me) return;
        setFullName((v) => v || me.full_name || '');
        setPhone((v) => v || me.phone || '');
        setEmail((v) => v || me.email || '');
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user]);

  // The page is built ahead of time, so its own "today" can be days old.
  const [today, setToday] = useState('');
  useEffect(() => setToday(todayString()), []);

  // Back from signing in: put the answers back.
  useEffect(() => {
    const draft = takeEyeCareDraft();
    if (!draft) return;
    setFullName(draft.fullName);
    setAge(draft.age);
    setPhone(draft.phone);
    setEmail(draft.email);
    setGender(draft.gender);
    setConditions(draft.conditions);
    setHistoryNotes(draft.historyNotes);
    setRx(draft.rx);
    setBranchId(draft.branchId);
    setDate(draft.date);
    setTime(draft.time);
    setRestored(true);
  }, []);

  // Keep the chosen time only while it is still offered.
  useEffect(() => {
    if (!branchId || !date || slotsLoading) return;
    setTime((current) => (slots.includes(current) ? current : ''));
  }, [branchId, date, slots, slotsLoading]);

  // Runs after the commit that painted the error text, so the field is already
  // marked aria-invalid when it receives focus.
  useEffect(() => {
    if (!focusTarget) return;
    document.getElementById(FIELD_IDS[focusTarget] ?? focusTarget)?.focus();
    setFocusTarget(null);
  }, [focusTarget]);

  function toggleCondition(label) {
    setConditions((prev) => {
      if (label === NONE) return prev.includes(NONE) ? [] : [NONE];
      const next = prev.includes(label)
        ? prev.filter((c) => c !== label)
        : [...prev.filter((c) => c !== NONE), label];
      return next;
    });
  }

  function setRxValue(eye, col, value) {
    setRx((prev) => ({ ...prev, [eye]: { ...prev[eye], [col]: value } }));
  }

  function validate() {
    const next = {};
    if (!fullName.trim()) next.fullName = 'Please tell us your name.';
    if (!phone.trim()) next.phone = 'We need a phone number to confirm by SMS.';
    else if (!isKenyanPhone(phone)) next.phone = KENYAN_PHONE_HINT;
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      next.email = 'Enter a valid email address.';
    if (age.trim() && (!/^\d{1,3}$/.test(age.trim()) || Number(age) > 120))
      next.age = 'Enter an age between 0 and 120, in whole years.';
    const unreadable = RX_CELLS.filter(
      ({ eye, column }) => readRxNumber(column, rx[eye][column]) === null,
    );
    if (unreadable.length) next.rx = unreadable;
    if (!branchId) next.branchId = 'Choose the branch you would like to visit.';
    if (!date) next.date = 'Choose a preferred date.';
    if (!time) next.time = 'Choose an available time.';
    setErrors(next);
    return next;
  }

  function keepAnswers() {
    saveEyeCareDraft({
      ...{ fullName, age, phone, email, gender, conditions, historyNotes, rx },
      ...{ branchId, date, time },
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting || authLoading) return;
    setSubmitError('');

    const found = validate();
    if (Object.keys(found).length) {
      // Send focus to the first field the customer needs to fix. This is a
      // state flag consumed by an effect rather than a direct focus() call:
      // `aria-invalid` is not on the element yet at this point in the tick, and
      // a rAF callback would not run at all if the tab were backgrounded.
      const first = FIELD_ORDER.find((k) => found[k]);
      setFocusTarget(first === 'rx' ? found.rx[0].id : first);
      return;
    }

    if (!user) {
      keepAnswers();
      router.push(signInPath('/eye-care#eye-care-form'));
      return;
    }

    // Busy from the first tap: the consent check asks the server too.
    setSubmitting(true);
    try {
      // Health-data consent, once per consent version (0084).
      if (!(await ensureConsent())) {
        setSubmitError('Please accept the health-data consent to book an eye examination.');
        return;
      }

      // Book the visit first: it owns the slot, and the eye record links to it.
      const appointment = await bookAppointment(
        {
          branchId,
          date,
          time,
          type: 'eye_test',
          notes: 'Eye-care intake submitted — see the linked eye record.',
        },
        unsure,
      );

      // Then persist the clinical intake itself. If this second call fails the
      // appointment still stands, so the customer is told their visit is booked
      // rather than being sent back into a form that would double-book them.
      let recordSaved = true;
      try {
        await api.eyeRecords.create(
          buildEyeRecord(
            { fullName, age, phone, email, gender, conditions, historyNotes, rx },
            appointment.id,
          ),
        );
      } catch (recordErr) {
        recordSaved = false;
        console.error('[eye-care] eye record save failed:', recordErr);
      }

      // From the booking itself: after a lost answer it can be the one from an
      // earlier try, and the form may have been changed since.
      setBooked({
        when: new Intl.DateTimeFormat('en-KE', {
          dateStyle: 'full',
          timeStyle: 'short',
          timeZone: 'Africa/Nairobi',
        }).format(new Date(appointment.scheduled_at)),
        branch: branches.find((b) => b.id === appointment.branch_id)?.name ?? 'your branch',
        recordSaved,
      });
    } catch (err) {
      console.error('[eye-care] submission failed:', err);
      // The session ended: the page is about to go to sign-in and come back.
      if (err?.status === 401) keepAnswers();
      setSubmitError(
        customerErrorMessage(err, 'Your eye test was not booked. Please try again in a moment.'),
      );
      // The slot may have been taken while the form was open, by them if we do
      // not know the outcome.
      if (!unsure.current) void refreshSlots();
    } finally {
      setSubmitting(false);
    }
  }

  if (booked) {
    return (
      <div
        role="status"
        className="flex w-full flex-col items-center rounded-[32px] border-t-[0.8px] border-[#F3F4F6] bg-white p-8 text-center shadow-[0px_25px_56px_-12px_rgba(0,0,0,0.25)] lg:p-10 xl:w-[786px]"
      >
        <div className="bg-brand-blue flex h-[64px] w-[64px] items-center justify-center rounded-full">
          <svg width="30" height="30" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path d="M11.6663 3.5L5.24967 9.91667L2.33301 7" stroke="#FFFFFF" strokeWidth="1.6" />
          </svg>
        </div>
        <h2 className="font-poppins mt-6 text-[24px] font-bold text-[#0F0F0F]">
          {booked.recordSaved ? 'Your eye record is in' : 'Your eye test is booked'}
        </h2>
        <p className="font-inter mt-3 max-w-[420px] text-[16px] leading-[24px] text-[#717182]">
          We have booked your eye test at {booked.branch}, {booked.when}. We will confirm by SMS
          shortly. The eye test is paid at the branch on the day; nothing is charged now.
        </p>
        {!booked.recordSaved ? (
          <p className="font-inter mt-4 max-w-[420px] rounded-[14px] bg-[#FFF6E5] px-4 py-3 text-[14px] leading-[20px] text-[#8A5A00]">
            Your appointment stands, but we could not save your health and prescription details.
            Bring them with you and we will record them at the branch.
          </p>
        ) : null}
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <a
            href="/profile"
            className="font-poppins bg-brand-blue inline-flex h-[48px] items-center justify-center rounded-full px-8 text-[16px] font-semibold text-white transition-colors hover:bg-[#1e2361]"
          >
            View my appointments
          </a>
          <a
            href="/shop"
            className="font-poppins border-brand-blue text-brand-blue hover:bg-brand-blue/5 inline-flex h-[48px] items-center justify-center rounded-full border-2 px-8 text-[16px] font-semibold transition-colors"
          >
            Browse frames
          </a>
        </div>
      </div>
    );
  }

  // P-03: `min-w-0` so the 560px-wide prescription table in section 03 scrolls
  // inside its own `overflow-x-auto` container instead of setting this form's
  // min-content width. Without it the form — and with it the whole page — laid
  // out at 571px on a 375px screen, and /eye-care scrolled sideways.
  return (
    <form
      id="eye-care-form"
      onSubmit={handleSubmit}
      noValidate
      className="relative flex w-full min-w-0 scroll-mt-28 flex-col rounded-[32px] border-t-[0.8px] border-[#F3F4F6] bg-white p-6 shadow-[0px_25px_56px_-12px_rgba(0,0,0,0.25)] lg:p-10 xl:w-[786px]"
    >
      {consentDialog}
      {restored ? (
        <p
          role="status"
          className="font-inter text-brand-blue mb-[24px] rounded-[14px] bg-[#EEF0FF] px-[16px] py-[12px] text-[14px] leading-[20px]"
        >
          You are signed in and we kept your answers. Check them, then submit your eye record.
        </p>
      ) : null}
      {/* ── 01 Personal details ─────────────────────────────────────────── */}
      <StepHeader number="01" title="Personal details" subtitle="Who we're seeing today" />

      <div className="mt-[40px] flex flex-col gap-[20px]">
        <div className="flex flex-col gap-[20px] md:flex-row md:gap-[40px]">
          <div className="flex w-full flex-col gap-[8px] md:w-[333px]">
            <label htmlFor="eye-full-name" className={LABEL}>
              Full Name <span className="text-[#B51A13]">*</span>
            </label>
            <input
              id="eye-full-name"
              type="text"
              autoComplete="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              maxLength={200}
              aria-invalid={errors.fullName ? 'true' : undefined}
              aria-describedby={errors.fullName ? 'eye-full-name-err' : undefined}
              placeholder="Enter your name"
              className={FIELD}
            />
            <FieldError id="eye-full-name-err">{errors.fullName}</FieldError>
          </div>

          <div className="flex w-full flex-col gap-[8px] md:w-[333px]">
            <label htmlFor="eye-age" className={LABEL}>
              Age
            </label>
            <input
              id="eye-age"
              type="number"
              inputMode="numeric"
              min="0"
              max="120"
              value={age}
              onChange={(e) => setAge(e.target.value)}
              aria-invalid={errors.age ? 'true' : undefined}
              aria-describedby={errors.age ? 'eye-age-err' : undefined}
              placeholder="Age"
              className={FIELD}
            />
            <FieldError id="eye-age-err">{errors.age}</FieldError>
          </div>
        </div>

        <div className="flex flex-col gap-[20px] md:flex-row md:gap-[40px]">
          <div className="flex w-full flex-col gap-[8px] md:w-[333px]">
            <label htmlFor="eye-phone" className={LABEL}>
              Phone number <span className="text-[#B51A13]">*</span>
            </label>
            <input
              id="eye-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              aria-invalid={errors.phone ? 'true' : undefined}
              aria-describedby={errors.phone ? 'eye-phone-err' : undefined}
              placeholder="+254 700 000 000"
              className={FIELD}
            />
            <FieldError id="eye-phone-err">{errors.phone}</FieldError>
          </div>

          <div className="flex w-full flex-col gap-[8px] md:w-[333px]">
            <label htmlFor="eye-email" className={LABEL}>
              Email
            </label>
            <input
              id="eye-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={errors.email ? 'true' : undefined}
              aria-describedby={errors.email ? 'eye-email-err' : undefined}
              placeholder="yourname@gmail.com"
              className={`${FIELD} placeholder:text-[#0A0A0A]/50`}
            />
            <FieldError id="eye-email-err">{errors.email}</FieldError>
          </div>
        </div>

        <div className="flex flex-col gap-[20px] md:flex-row md:gap-[40px]">
          <div className="flex w-full flex-col gap-[8px] md:w-[333px]">
            <label htmlFor="eye-gender" className={LABEL}>
              Gender
            </label>
            <select
              id="eye-gender"
              value={gender}
              onChange={(e) => setGender(e.target.value)}
              className={`${FIELD} cursor-pointer bg-white text-[#0A0A0A]`}
            >
              <option value="">Select</option>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
              <option value="Others">Others</option>
              <option value="Prefer not to say">Prefer not to say</option>
            </select>
          </div>
        </div>
      </div>

      {/* ── 02 Eye & health history ─────────────────────────────────────── */}
      <div className="mt-[40px] flex w-full flex-col gap-[24px]">
        <StepHeader
          number="02"
          title="Eye & health history"
          subtitle="Helps us catch what a fresh exam might miss"
        />

        <fieldset className="flex flex-col gap-[16px]">
          <legend className="font-poppins mb-2 text-[16px] font-semibold leading-[21px] text-[#161616]">
            Do any of these apply to you?{' '}
            <span className="font-normal text-[#898989]">(Select all that apply)</span>
          </legend>
          <div className="flex flex-wrap items-center gap-[12px]">
            {CONDITIONS.map((label) => {
              const checked = conditions.includes(label);
              return (
                <label
                  key={label}
                  className={`focus-within:ring-brand-blue/40 flex min-h-[44px] w-fit max-w-full cursor-pointer items-center gap-[10px] rounded-[14px] border-[0.8px] px-[20px] py-[12px] transition-colors focus-within:ring-2 ${
                    checked ? 'border-brand-blue bg-[#EEF0FF]' : 'border-[#E5E7EB] bg-[#FBFBFF]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCondition(label)}
                    className="accent-brand-blue h-[19px] w-[19px] shrink-0 cursor-pointer rounded-[4px] border-[0.8px] border-[#E5E7EB] bg-white"
                  />
                  <span className="font-inter text-[16px] font-normal leading-[1.25] text-[#0A0A0A]">
                    {label}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="flex w-full flex-col gap-[12px]">
          <label
            htmlFor="eye-history-notes"
            className="font-inter text-[16px] font-normal leading-[100%] text-[#0A0A0A]"
          >
            Past prescriptions or notes (optional)
          </label>
          <textarea
            id="eye-history-notes"
            value={historyNotes}
            onChange={(e) => setHistoryNotes(e.target.value)}
            maxLength={2000}
            placeholder="e.g. last tested in 2024"
            className="font-inter focus:border-brand-blue focus-visible:ring-brand-blue/40 h-[76px] w-full resize-none rounded-[14px] border-[0.8px] border-[#E5E7EB] bg-[#FBFBFF] px-[20px] py-[12px] text-[16px] font-normal transition-colors placeholder:text-[#0A0A0A]/50 focus-visible:outline-none focus-visible:ring-2"
          />
        </div>
      </div>

      {/* ── 03 Current prescription ─────────────────────────────────────── */}
      <div className="mt-[40px] flex w-full flex-col gap-[24px]">
        <StepHeader
          number="03"
          title="Current prescription"
          subtitle="(If known) Leave blank if you'd rather we test fresh"
        />

        {/*
          Was an absolutely-positioned pixel grid inside `hidden md:block`, so
          the whole section vanished on mobile and none of the ten inputs had a
          label. A real table keeps the same look, works at every width, and
          gives each cell an accessible name via scope="col"/scope="row".
        */}
        <div className="w-full overflow-x-auto rounded-[14px] border-[0.8px] border-[#E5E7EB] bg-[#FBFBFF]">
          <table className="w-full min-w-[560px] border-collapse">
            <caption className="sr-only">
              Current spectacle prescription for the right and left eye
            </caption>
            <thead>
              <tr className="border-b-[1px] border-[#E3E3E6] bg-[#F5F5FF]">
                <th
                  scope="col"
                  className="font-poppins px-[20px] py-[16px] text-left text-[16px] font-semibold leading-[21px] text-[#0F0F0F]"
                >
                  Eye
                </th>
                {RX_COLUMNS.map((c) => (
                  <th
                    key={c.key}
                    scope="col"
                    className="font-poppins px-[8px] py-[16px] text-left text-[16px] font-semibold leading-[21px] text-[#0F0F0F]"
                  >
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {RX_EYES.map((eye) => (
                <tr key={eye.key}>
                  <th scope="row" className="px-[20px] py-[12px] text-left">
                    <span className="flex items-center gap-[8px]">
                      <span className="h-[12px] w-[12px] rounded-full bg-[#E53935]" />
                      <span className="font-poppins whitespace-nowrap text-[16px] font-semibold leading-[21px] text-[#E53935]">
                        {eye.label}
                      </span>
                    </span>
                  </th>
                  {RX_CELLS.filter((cell) => cell.eye === eye.key).map((c) => (
                    <td key={c.id} className="px-[8px] py-[12px]">
                      <label className="sr-only" htmlFor={c.id}>
                        {c.label}
                      </label>
                      {/* No inputMode: the iPhone's number pad has no minus sign. */}
                      <input
                        id={c.id}
                        type="text"
                        value={rx[c.eye][c.column]}
                        onChange={(ev) => setRxValue(c.eye, c.column, ev.target.value)}
                        aria-invalid={errors.rx?.includes(c) ? 'true' : undefined}
                        aria-describedby={errors.rx?.includes(c) ? 'eye-rx-err' : undefined}
                        placeholder={c.placeholder}
                        className="font-inter focus:border-brand-blue focus-visible:ring-brand-blue/40 aria-[invalid]:border-danger h-[38px] w-[76px] rounded-[8px] border-[0.8px] border-[#E5E7EB] bg-white px-[12px] text-[16px] font-normal transition-colors focus-visible:outline-none focus-visible:ring-2"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <FieldError id="eye-rx-err">
          {errors.rx
            ? `Please check ${errors.rx.map((c) => c.label).join(', ')}. Use a number such as -1.25, or leave the box empty.`
            : null}
        </FieldError>
      </div>

      {/* ── 04 Preferred appointment ────────────────────────────────────── */}
      <div className="mt-[40px] flex w-full flex-col gap-[24px]">
        <StepHeader
          number="04"
          title="Preferred appointment"
          subtitle="We’ll confirm by SMS within the hour"
        />

        <div className="flex flex-col gap-[20px] md:flex-row md:gap-[40px]">
          <div className="flex w-full flex-col gap-[8px] md:w-[333px]">
            <label htmlFor="eye-branch" className={LABEL}>
              Branch <span className="text-[#B51A13]">*</span>
            </label>
            <select
              id="eye-branch"
              value={branchId}
              onChange={(e) => {
                setBranchId(e.target.value);
                setTime('');
              }}
              aria-invalid={errors.branchId ? 'true' : undefined}
              aria-describedby={errors.branchId ? 'eye-branch-err' : undefined}
              className={`${FIELD} cursor-pointer bg-white text-[#0A0A0A]`}
            >
              <option value="">
                {branches.length > 0
                  ? 'Select a branch'
                  : branchesLoading
                    ? 'Loading branches…'
                    : branchesFailed
                      ? 'Branches could not be loaded'
                      : 'No branch is taking online bookings'}
              </option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            {branchesFailed && branches.length === 0 && !branchesLoading ? (
              <p role="alert" className="font-inter text-danger text-[13px] leading-[18px]">
                We could not load our branches.{' '}
                <button
                  type="button"
                  onClick={() => void reloadBranches()}
                  className="font-semibold underline underline-offset-2"
                >
                  Try again
                </button>
              </p>
            ) : (
              <FieldError id="eye-branch-err">{errors.branchId}</FieldError>
            )}
          </div>

          <div className="flex w-full flex-col gap-[8px] md:w-[333px]">
            <label htmlFor="eye-date" className={LABEL}>
              Preferred date <span className="text-[#B51A13]">*</span>
            </label>
            <input
              id="eye-date"
              type="date"
              min={today || undefined}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setTime('');
              }}
              aria-invalid={errors.date ? 'true' : undefined}
              aria-describedby={errors.date ? 'eye-date-err' : undefined}
              className={`${FIELD} bg-transparent text-[#0A0A0A]`}
            />
            <FieldError id="eye-date-err">{errors.date}</FieldError>
          </div>
        </div>

        <div className="flex w-full flex-col gap-[8px]">
          <label htmlFor="eye-time" className={LABEL}>
            Preferred time <span className="text-[#B51A13]">*</span>
          </label>
          <select
            id="eye-time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            disabled={!branchId || !date || slotsLoading || !slots.length}
            aria-invalid={errors.time ? 'true' : undefined}
            aria-describedby={errors.time ? 'eye-time-err' : 'eye-time-hint'}
            className={`${FIELD} cursor-pointer bg-white text-[#0A0A0A] disabled:cursor-not-allowed disabled:bg-[#F5F5F5] disabled:text-[#898989] md:w-[333px]`}
          >
            <option value="">
              {slotsLoading
                ? 'Checking availability…'
                : !branchId || !date
                  ? 'Pick a branch and date first'
                  : slots.length
                    ? 'Select a time'
                    : slotsError
                      ? 'Times could not be loaded'
                      : 'No times available'}
            </option>
            {slots.map((s) => (
              <option key={s} value={s}>
                {formatSlotLabel(s)}
              </option>
            ))}
          </select>
          {slotsError && !slotsLoading ? (
            <p role="alert" className="font-inter text-danger text-[13px] leading-[18px]">
              {slotsError}{' '}
              <button
                type="button"
                onClick={() => void refreshSlots()}
                className="font-semibold underline underline-offset-2"
              >
                Try again
              </button>
            </p>
          ) : (
            <p id="eye-time-hint" className="font-inter text-ink-muted text-[13px] leading-[18px]">
              {!branchId || !date || slotsLoading || slots.length > 0
                ? 'Only times the branch actually has free are listed.'
                : closedReason
                  ? `Closed: ${closedReason}. Please pick another date.`
                  : 'No times left on this date. Please pick another.'}
            </p>
          )}
          <FieldError id="eye-time-err">{errors.time}</FieldError>
        </div>

        {submitError ? (
          <p
            role="alert"
            className="font-inter rounded-[14px] bg-[#FDECEA] px-[16px] py-[12px] text-[14px] leading-[20px] text-[#B51A13]"
          >
            {submitError}
          </p>
        ) : null}

        {!authLoading && !user ? (
          <p className="font-inter text-[14px] leading-[20px] text-[#717182]">
            You’ll be asked to sign in when you submit, so we can attach this record to your
            account. We keep your answers while you do.
          </p>
        ) : null}

        <button
          type="submit"
          disabled={submitting || authLoading}
          className="bg-brand-blue hover:bg-brand-blue-deep focus-visible:ring-brand-blue/40 mt-[16px] flex h-[54px] w-full items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-4 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className="font-poppins text-center text-[20.25px] font-semibold leading-[30.38px] text-white">
            {submitting ? 'Submitting…' : 'Submit my eye record'}
          </span>
        </button>
      </div>
    </form>
  );
}
