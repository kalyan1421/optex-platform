-- ─────────────────────────────────────────────────────────────────────────────
-- 0082_clinic_followups.sql
--
-- R5 clinic follow-ups, part 1: the optometrist's registration number,
-- admin-configurable consultation types, the clinic queue's check-in stamp,
-- and a rendered-PDF snapshot of who signed a prescription.
--
-- REGISTRATION NUMBER
--   `staff_users.registration_number` is the optometrist's professional
--   registration (Kenya: the Optometrists & Opticians register). Nullable: the
--   owner has not said whether it is mandatory, and an empty value must not
--   block the clinic. The API only accepts it for doctor-role staff.
--   `prescriptions.issued_by_registration` snapshots it at issue time, for the
--   same reason `issued_by_name` is a snapshot: a signed prescription must keep
--   printing what was true when it was signed, even if the directory changes.
--
-- CONSULTATION TYPES
--   Admin-edited data, not an enum. Seeded with two types at fee KES 0 and
--   `owner_to_confirm = true` — the owner has not confirmed names, durations or
--   fees. The admin UI shows a badge until someone saves the row.
--   Appointments and consultations reference a type (ON DELETE SET NULL; the
--   admin UI deactivates rather than deletes). Appointments keep the legacy
--   free-text `type` column untouched (eye_test/frame_fitting/consultation).
--
-- QUEUE
--   `appointments.checked_in_at`: set when reception checks the patient in.
--   The queue state (checked-in / in consultation / done) is derived from it
--   plus the consultation's status, so there is no second status to drift.
--
-- PREFERRED OPTOMETRIST
--   `appointments.optometrist_id` (auth user id, like consultations.optometrist_id):
--   the optometrist the customer picked, or NULL for "any available".
-- ─────────────────────────────────────────────────────────────────────────────

set search_path = public;

-- ─── Registration number ────────────────────────────────────────────────────

alter table staff_users
  add column if not exists registration_number text
    check (registration_number is null or char_length(registration_number) between 1 and 60);

comment on column staff_users.registration_number is
  'Optometrist professional registration number. Nullable (owner to confirm whether mandatory); only set for doctor-role staff.';

alter table prescriptions
  add column if not exists issued_by_registration text;

comment on column prescriptions.issued_by_registration is
  'Snapshot of the issuing optometrist''s registration number at signing (0082).';

-- ─── Consultation types ─────────────────────────────────────────────────────

create table if not exists consultation_types (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (char_length(name) between 1 and 80),
  duration_minutes int  not null default 30 check (duration_minutes between 5 and 240),
  fee_kes          numeric(10,2) not null default 0 check (fee_kes >= 0),
  active           boolean not null default true,
  sort_order       int not null default 0,
  -- Seeded placeholder values the owner has not confirmed (name, duration, fee).
  owner_to_confirm boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create unique index if not exists consultation_types_name_idx
  on consultation_types (lower(name));

comment on table consultation_types is
  'R5 follow-up: admin-configurable consultation types (name, duration, fee KES, active). Seeded rows are owner_to_confirm.';

alter table consultation_types enable row level security;
-- No policies: read through the API (public booking options) like branches settings.

insert into consultation_types (name, duration_minutes, fee_kes, active, sort_order, owner_to_confirm)
values
  ('Eye examination',      30, 0, true, 10, true),
  ('Contact lens fitting', 45, 0, true, 20, true)
on conflict do nothing;

alter table appointments
  add column if not exists consultation_type_id uuid references consultation_types(id) on delete set null,
  add column if not exists optometrist_id       uuid references auth.users(id) on delete set null,
  add column if not exists checked_in_at        timestamptz;

create index if not exists appointments_optometrist_idx
  on appointments (optometrist_id, scheduled_at) where optometrist_id is not null;

comment on column appointments.optometrist_id is
  'Optometrist the customer asked for (auth user id), or NULL = any available (0082).';
comment on column appointments.checked_in_at is
  'When reception checked the patient in (clinic queue, 0082).';

alter table consultations
  add column if not exists consultation_type_id uuid references consultation_types(id) on delete set null;

-- ─── Permission ─────────────────────────────────────────────────────────────

insert into public.permissions (id, description) values
  ('clinic.manage', 'Configure consultation types and optometrist working patterns and leave.')
on conflict (id) do nothing;

insert into public.role_permissions (role_id, permission_id) values
  ('super_admin', 'clinic.manage')
on conflict do nothing;
