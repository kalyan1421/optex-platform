-- 0072_appointment_slot_settings.sql
--
-- Wave 3 (admin-ops): per-branch appointment slot settings, editable from the
-- admin panel instead of fixed in code.
--
-- What already existed (and is reused, not duplicated):
--   branches.hours     (0001)  opening hours per weekday, {"mon": ["09:00","18:00"], "sun": null, ...}
--   branches.breaks    (0015)  a break per weekday, same shape
--   branches.capacity  (0018)  max non-cancelled bookings per slot, trigger-enforced
--
-- What was missing:
--   branches.slot_minutes      the slot length. The API hard-coded 30.
--   multiple breaks per day    `breaks.<day>` may now also be an ARRAY of
--                              windows, [["10:30","10:45"],["13:00","14:00"]].
--                              The legacy single-window value stays valid, so no
--                              data rewrite is needed; the API normalises both.
--   appointments.settings      permission to edit the above (Super Admin; Branch
--                              Manager for their own branch only, enforced in
--                              the API from the JWT branch_id).

alter table public.branches
  add column if not exists slot_minutes int not null default 30;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'branches_slot_minutes_check'
  ) then
    alter table public.branches
      add constraint branches_slot_minutes_check
      check (slot_minutes in (10, 15, 20, 30, 45, 60, 90, 120));
  end if;
end
$$;

comment on column public.branches.slot_minutes is
  'Appointment slot length in minutes (one of 10/15/20/30/45/60/90/120). Slots are generated on this grid across branches.hours, minus branches.breaks.';
comment on column public.branches.breaks is
  'Breaks per weekday: either one ["HH:MM","HH:MM"] window or an array of them; null/omitted = no break. A slot overlapping any break is not offered.';

insert into public.permissions (id, description) values
  ('appointments.settings', 'Edit a branch''s appointment slot settings (slot length, opening hours, breaks, bookings per slot).')
on conflict (id) do nothing;

insert into public.role_permissions (role_id, permission_id) values
  ('super_admin',    'appointments.settings'),
  ('branch_manager', 'appointments.settings')
on conflict do nothing;
