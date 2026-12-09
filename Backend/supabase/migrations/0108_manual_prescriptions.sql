-- ─────────────────────────────────────────────────────────────────────────────
-- 0108_manual_prescriptions.sql
--
-- Customers can type their power into the app's lens flow instead of
-- uploading a photo of their prescription (`POST /api/prescriptions/manual`).
--
-- A typed-in prescription is a third `source` beside the two from 0066:
--   * `upload`       — customer-supplied file, pending→processed review queue;
--   * `consultation` — issued and signed by an Optex optometrist;
--   * `manual`       — values the customer typed themselves. No file, not
--                      signed, and it joins the same review queue as uploads
--                      (status `pending`) so an optician checks it before
--                      lenses are cut.
--
-- What changes
--   1. The `source` CHECK allows 'manual'. 0066 declared that CHECK inline, so
--      Postgres named it (`prescriptions_source_check` locally); the name is not
--      guaranteed on every database, so it is found by its definition and
--      dropped, then re-added under a fixed name.
--   2. `prescriptions_issued_shape` (0066) only exempted `upload` from the
--      issued-prescription shape; a manual row would fail it. It now exempts
--      `manual` as well.
--   3. A manual row has its own shape: no file, no consultation, not signed.
--   4. The customer read policy lets a customer read their own manual rows,
--      exactly as they read their own uploads.
--
-- Idempotent: every constraint is dropped if present before it is added, so a
-- re-run (the Docker runner re-applies files it has not recorded) is safe.
-- ─────────────────────────────────────────────────────────────────────────────

set search_path = public;

-- 1. source CHECK — find it by definition, whatever it is called.
do $$
declare
  r record;
begin
  for r in
    select conname
      from pg_constraint
     where conrelid = 'public.prescriptions'::regclass
       and contype = 'c'
       and conname not in ('prescriptions_issued_shape', 'prescriptions_manual_shape')
       and pg_get_constraintdef(oid) ~ '\msource\M'
  loop
    execute format('alter table public.prescriptions drop constraint %I', r.conname);
  end loop;
end
$$;

alter table prescriptions
  add constraint prescriptions_source_check
  check (source in ('upload', 'consultation', 'manual'));

-- 2. Issued shape: uploads and manual entries are exempt.
alter table prescriptions drop constraint if exists prescriptions_issued_shape;
alter table prescriptions
  add constraint prescriptions_issued_shape check (
    source in ('upload', 'manual')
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

-- 3. Manual shape: typed values only — nothing to download, nothing signed.
alter table prescriptions drop constraint if exists prescriptions_manual_shape;
alter table prescriptions
  add constraint prescriptions_manual_shape check (
    source <> 'manual'
    or (
      file_url is null
      and consultation_id is null
      and signed_at is null
      and issued_by is null
      and prescription_number is null
    )
  );

comment on column prescriptions.source is
  'upload = customer-supplied file (review queue); manual = values the customer typed in the app (review queue, no file); consultation = e-prescription issued and signed by an optometrist (CR-01 R5).';

-- 4. RLS: a customer reads their own uploads and manual entries, and their
--    issued prescriptions once signed (unchanged from 0066).
drop policy if exists "customer reads own scripts" on prescriptions;
create policy "customer reads own scripts"
  on prescriptions for select
  using (
    (customer_id = current_customer_id()
      and (source in ('upload', 'manual') or signed_at is not null))
    or is_super_admin()
  );
