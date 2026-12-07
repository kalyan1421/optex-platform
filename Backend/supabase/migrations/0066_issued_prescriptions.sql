-- ─────────────────────────────────────────────────────────────────────────────
-- 0066_issued_prescriptions.sql
--
-- CR-01 R5, part 2: e-prescriptions issued from a finalised consultation.
--
-- WHY REUSE `prescriptions` (0001) THIS TIME
--   0037 kept self-reported intake OUT of this table because those rows are
--   not prescriptions — nothing to download, nothing to verify. An issued
--   e-prescription is the opposite: it IS a prescription, the same artefact a
--   customer otherwise uploads a photo of, just written by our own optometrist.
--   Keeping both in one table means anything that consumes "a customer's
--   prescription" (order lines, the lens configurator) reads one place.
--   A `source` discriminator keeps the two pipelines apart where they differ:
--     * `upload`       — customer-supplied file, pending→processed review queue;
--     * `consultation` — issued by an optometrist: no file, born `processed`,
--                        signed (`signed_at` + `issued_by`) and immutable.
--   The 0037 shape objection (single PD, no ADD) is fixed here by adding
--   per-eye ADD and PD columns; uploads keep using `pd`.
--
-- RLS
--   "customer reads own scripts" (0002) is replaced: a customer still reads
--   every upload of their own, but an issued prescription only once it is
--   signed. Issued rows are only ever inserted already signed by the API, so
--   in practice that is all of them — the condition is defence in depth for
--   any future draft/unsigned state. Customers have had no INSERT policy since
--   0050, so a forged "issued" row cannot be written with the anon key.
--
-- IMMUTABILITY
--   A signed prescription's clinical content cannot change (trigger below).
--   Permitted later writes: `superseded_at` (when an amended consultation
--   issues a replacement) and `pdf_path` (a rendered PDF, once something
--   renders one). DELETE stays possible on purpose: account deletion (0046)
--   erases a customer's prescriptions not tied to an order (DPA 2019 s.40);
--   the signed clinical record survives in `consultations`.
-- ─────────────────────────────────────────────────────────────────────────────

set search_path = public;

alter table prescriptions
  add column source            text not null default 'upload'
                               check (source in ('upload', 'consultation')),
  add column consultation_id   uuid references consultations(id),
  add column branch_id         uuid references branches(id),
  add column add_od            numeric(4,2),
  add column add_os            numeric(4,2),
  add column pd_od             numeric(4,1),
  add column pd_os             numeric(4,1),
  add column va_od             text,
  add column va_os             text,
  add column recommendations   text,
  add column prescription_number text unique,
  add column issued_by         uuid references auth.users(id),
  add column issued_by_name    text,
  add column signed_at         timestamptz,
  add column valid_until       date,
  add column superseded_at     timestamptz,
  -- Storage path of a rendered PDF in the private `prescriptions` bucket, once
  -- one is generated. Null today: the clients print from HTML (print CSS).
  add column pdf_path          text;

alter table prescriptions
  add constraint prescriptions_issued_shape check (
    source = 'upload'
    or (
      consultation_id is not null
      and issued_by is not null
      and issued_by_name is not null
      and signed_at is not null
      and valid_until is not null
      and prescription_number is not null
      and file_url is null
    )
  );

comment on column prescriptions.source is
  'upload = customer-supplied file (review queue); consultation = e-prescription issued and signed by an optometrist (CR-01 R5).';
comment on column prescriptions.superseded_at is
  'Set when an amended consultation issues a replacement prescription. The replaced one stays readable, marked superseded.';

-- One issued prescription per consultation version.
create unique index prescriptions_one_per_consultation_idx
  on prescriptions(consultation_id) where consultation_id is not null;
-- The customer's issued list, newest first.
create index prescriptions_customer_issued_idx
  on prescriptions(customer_id, signed_at desc) where source = 'consultation';

-- ─── RLS ────────────────────────────────────────────────────────────────────

drop policy if exists "customer reads own scripts" on prescriptions;
create policy "customer reads own scripts"
  on prescriptions for select
  using (
    (customer_id = current_customer_id()
      and (source = 'upload' or signed_at is not null))
    or is_super_admin()
  );

-- ─── Immutability of signed prescriptions ──────────────────────────────────

create or replace function prescriptions_guard_signed()
returns trigger
language plpgsql
as $$
begin
  if old.source = 'consultation' and old.signed_at is not null then
    if (to_jsonb(new) - 'superseded_at' - 'pdf_path')
       = (to_jsonb(old) - 'superseded_at' - 'pdf_path')
       and (old.superseded_at is null or new.superseded_at = old.superseded_at)
    then
      return new;
    end if;
    raise exception 'prescription_signed: an issued prescription is immutable'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger prescriptions_guard_signed
  before update on prescriptions
  for each row execute function prescriptions_guard_signed();

-- ─── Finalise a consultation (atomic; lives here because it also touches
--     the prescription columns added above) ──────────────────────────────
-- Finalising an amendment has to stamp the version it replaces AND finalise
-- the new one in one transaction: done as two PostgREST calls, a failure in
-- between would leave either two current records (blocked by the unique
-- index, so the call fails) or a superseded record with no finalised
-- successor. The API validates completeness first; this function re-checks
-- the state under a row lock so two concurrent finalise clicks cannot both win.

create or replace function finalise_consultation(p_id uuid)
returns setof consultations
language plpgsql
security definer set search_path = public
as $$
declare
  v consultations;
begin
  select * into v from consultations where id = p_id for update;
  if not found then
    raise exception 'consultation_not_found' using errcode = 'P0001';
  end if;
  if v.status <> 'draft' then
    raise exception 'consultation_finalised' using errcode = 'P0001';
  end if;

  if v.supersedes_id is not null then
    update consultations
       set superseded_at = now(), superseded_by = v.id
     where id = v.supersedes_id
       and status = 'finalised'
       and superseded_at is null;
    if not found then
      raise exception 'consultation_predecessor_invalid' using errcode = 'P0001';
    end if;
    -- The replaced version's prescription, if one was issued, stops being current.
    update prescriptions
       set superseded_at = now()
     where consultation_id = v.supersedes_id
       and superseded_at is null;
  end if;

  update consultations
     set status = 'finalised', finalised_at = now()
   where id = v.id;

  return query select * from consultations where id = v.id;
end;
$$;

revoke all on function finalise_consultation(uuid) from public, anon, authenticated;
grant execute on function finalise_consultation(uuid) to service_role;
