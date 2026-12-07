-- ─────────────────────────────────────────────────────────────────────────────
-- 0065_consultations.sql
--
-- CR-01 R5 (doctor / optometrist module), part 1: the consultation record and
-- the optometrist's permissions.
--
-- WHAT A CONSULTATION IS
--   The clinical record an optometrist writes during an appointment: chief
--   complaint, history, findings (visual acuity, IOP, refraction per eye),
--   diagnosis, recommendations and a follow-up date. It starts as a `draft`
--   the optometrist saves as often as they like, and becomes `finalised` when
--   they sign it off. A finalised consultation is IMMUTABLE — enforced by the
--   trigger below as well as by the API, so a later bug or a direct SQL edit
--   cannot quietly rewrite what a clinician signed.
--
-- AMENDMENTS ARE NEW VERSIONS
--   Correcting a finalised record creates a new row (version n+1) pointing at
--   the one it supersedes, with a mandatory reason. The old row keeps its
--   content and is only stamped `superseded_at` / `superseded_by` when the
--   amendment itself is finalised. "Current" = the newest finalised version of
--   an appointment. Constraints:
--     * one row per (appointment, version);
--     * at most ONE open draft per appointment (no parallel amendments);
--     * at most ONE version per appointment that is not superseded and not a
--       draft — i.e. one current finalised record.
--   The brief asked for `appointment_id unique`; with versioning that becomes
--   "unique per version" plus the two partial indexes above, which is the same
--   guarantee (one live clinical record per visit) without losing history.
--
-- SCOPE
--   Staff reach this table only through the API (service-role client), the
--   same posture as `audit_log` and `staff_users` (0025): RLS on, no policies.
--   Customers never read consultations directly; what they get is the issued
--   prescription (0066), which carries its own RLS policy.
-- ─────────────────────────────────────────────────────────────────────────────

set search_path = public;

create type consultation_status as enum ('draft', 'finalised');

create table consultations (
  id               uuid primary key default gen_random_uuid(),

  -- The visit. RESTRICT, not SET NULL / CASCADE: a clinical record must not
  -- silently lose its visit, and appointments are never hard-deleted by the
  -- app (account deletion anonymises them instead — 0046).
  appointment_id   uuid not null references appointments(id) on delete restrict,
  customer_id      uuid not null references customers(id),
  -- Where the consultation happened, copied from the appointment (same
  -- denormalisation rationale as eye_records.branch_id in 0038).
  branch_id        uuid not null references branches(id),
  -- The optometrist who wrote this version (auth user id + name at the time).
  optometrist_id   uuid not null references auth.users(id),
  optometrist_name text not null,
  -- The intake the patient submitted with the booking, if any (0037).
  eye_record_id    uuid references eye_records(id) on delete set null,

  -- Versioning.
  version          int not null default 1 check (version >= 1),
  supersedes_id    uuid references consultations(id),
  amendment_reason text,
  superseded_at    timestamptz,
  superseded_by    uuid references consultations(id),

  -- Clinical content.
  chief_complaint  text,
  history          text,

  -- Visual acuity as written by the clinician ("6/6", "6/9-2", "N5", "CF").
  va_unaided_od    text,
  va_unaided_os    text,
  va_aided_od      text,
  va_aided_os      text,
  -- Intra-ocular pressure, mmHg.
  iop_od           numeric(4,1) check (iop_od is null or iop_od between 0 and 80),
  iop_os           numeric(4,1) check (iop_os is null or iop_os between 0 and 80),

  -- Refraction. Same precision as prescriptions (0001) / eye_records (0037)
  -- so one can be copied into the other without rounding.
  sphere_od        numeric(4,2) check (sphere_od is null or sphere_od between -30 and 30),
  sphere_os        numeric(4,2) check (sphere_os is null or sphere_os between -30 and 30),
  cyl_od           numeric(4,2) check (cyl_od is null or cyl_od between -15 and 15),
  cyl_os           numeric(4,2) check (cyl_os is null or cyl_os between -15 and 15),
  axis_od          int check (axis_od is null or axis_od between 0 and 180),
  axis_os          int check (axis_os is null or axis_os between 0 and 180),
  add_od           numeric(4,2) check (add_od is null or add_od between 0 and 5),
  add_os           numeric(4,2) check (add_os is null or add_os between 0 and 5),
  pd_od            numeric(4,1) check (pd_od is null or pd_od between 15 and 45),
  pd_os            numeric(4,1) check (pd_os is null or pd_os between 15 and 45),

  findings         text,
  diagnosis        text,
  recommendations  text,
  follow_up_date   date,

  status           consultation_status not null default 'draft',
  finalised_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  constraint consultations_version_unique unique (appointment_id, version),
  -- An amendment always says what it amends and why; an original never does.
  constraint consultations_amendment_shape check (
    (version = 1 and supersedes_id is null)
    or (version > 1 and supersedes_id is not null and amendment_reason is not null)
  ),
  -- finalised_at is set exactly when the record is finalised.
  constraint consultations_finalised_shape check (
    (status = 'finalised') = (finalised_at is not null)
  )
);

comment on table consultations is
  'CR-01 R5: an optometrist''s clinical record for one appointment. Draft until finalised; finalised rows are immutable (trigger) and corrected by inserting a new version that supersedes them.';
comment on column consultations.version is
  'Starts at 1; an amendment of a finalised record is a new row with version + 1 and supersedes_id pointing at it.';
comment on column consultations.superseded_at is
  'Stamped on the OLD version when its amendment is finalised. The only change a finalised row ever accepts.';

-- One open draft per appointment, one current finalised record per appointment.
create unique index consultations_one_draft_idx
  on consultations(appointment_id) where status = 'draft';
create unique index consultations_one_current_idx
  on consultations(appointment_id) where status = 'finalised' and superseded_at is null;

create index consultations_customer_idx on consultations(customer_id, created_at desc);
create index consultations_branch_idx   on consultations(branch_id, created_at desc);
create index consultations_optometrist_idx on consultations(optometrist_id, created_at desc);

-- ─── Immutability ───────────────────────────────────────────────────────────

create or replace function consultations_guard_finalised()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'finalised' then
      raise exception 'consultation_finalised: a finalised consultation cannot be deleted'
        using errcode = 'P0001';
    end if;
    return old;
  end if;

  if old.status = 'finalised' then
    -- The single permitted change: being superseded by an amendment, once.
    if old.superseded_at is null
       and new.superseded_at is not null
       and new.superseded_by is not null
       and (to_jsonb(new) - 'superseded_at' - 'superseded_by' - 'updated_at')
           = (to_jsonb(old) - 'superseded_at' - 'superseded_by' - 'updated_at')
    then
      return new;
    end if;
    raise exception 'consultation_finalised: a finalised consultation is immutable; amend it instead'
      using errcode = 'P0001';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger consultations_guard_finalised
  before update or delete on consultations
  for each row execute function consultations_guard_finalised();

alter table consultations enable row level security;
-- No policies: service-role (API) only, like audit_log / staff_users (0025).

-- ─── Permissions (extends 0025's matrix, per 0037's precedent) ──────────────

insert into public.permissions (id, description) values
  ('consultations.read',  'View the clinic schedule, consultations and patient clinical history.'),
  ('consultations.write', 'Start, save, finalise and amend consultations.'),
  ('prescriptions.issue', 'Issue (sign) an e-prescription from a finalised consultation.')
on conflict (id) do nothing;

-- The optometrist. 0025 reserved this role with zero permissions "until R5
-- ships"; 0037 deliberately left eye_records off it for R5 to grant here.
-- Nothing financial: no payments.*, dashboard/analytics, orders or customers
-- (customer list exposes order totals) — the clinic needs none of it.
insert into public.role_permissions (role_id, permission_id) values
  ('doctor', 'consultations.read'),
  ('doctor', 'consultations.write'),
  ('doctor', 'prescriptions.issue'),
  ('doctor', 'eye_records.read'),
  ('doctor', 'eye_records.write')
on conflict do nothing;

-- Super Admin holds everything (0025's rule).
insert into public.role_permissions (role_id, permission_id)
select 'super_admin', id from public.permissions
where id in ('consultations.read', 'consultations.write', 'prescriptions.issue')
on conflict do nothing;

-- An optometrist works at a branch: their schedule, eye-record queue and
-- patients are that branch's. Making the role branch-scoped means StaffModule
-- requires a branch when the role is assigned and writes it to
-- app_metadata.branch_id, which every scoped surface already reads.
update public.roles
   set is_branch_scoped = true,
       description = 'Optometrist: runs consultations at one branch, records findings and issues e-prescriptions. No access to orders, payments or finance.'
 where id = 'doctor';
