-- 0087_branch_closures.sql
--
-- Wave 4 (storefront follow-ups): public holidays and one-off closures.
--
-- Before this, the only way to stop bookings on a holiday was to edit a
-- branch's weekly hours and remember to put them back. `branch_closures` holds
-- dated exceptions instead:
--
--   branch_id   NULL = every branch (public holidays); otherwise one branch.
--   closed_on   the Nairobi calendar date.
--   start_time / end_time
--               both NULL = closed all day; both set = closed for that window
--               only (e.g. a staff meeting 14:00-16:00). Slots overlapping the
--               window are not offered.
--   reason      shown to customers: "Closed: <reason>".
--
-- The public slots endpoint (`GET /api/appointments/slots`) and every booking
-- path read this table. Admin manages it from Appointments -> Settings ->
-- Closures with the existing permissions: `appointments.read` to view,
-- `appointments.settings` to add or remove (0072). A Branch Manager can only
-- add closures for their own branch; all-branch closures need an unscoped
-- Super Admin (enforced in the API).
--
-- Service-role only (RLS on, zero policies), like the 0025 tables: the
-- storefront and app read closures through the API.

create table if not exists public.branch_closures (
  id          uuid primary key default gen_random_uuid(),
  branch_id   uuid references public.branches (id) on delete cascade,
  closed_on   date not null,
  start_time  time,
  end_time    time,
  reason      text not null check (char_length(btrim(reason)) between 1 and 120),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint branch_closures_window_check check (
    (start_time is null and end_time is null)
    or (start_time is not null and end_time is not null and start_time < end_time)
  )
);

create index if not exists branch_closures_date_idx
  on public.branch_closures (closed_on, branch_id);

alter table public.branch_closures enable row level security;

comment on table public.branch_closures is
  'Dated closures. branch_id NULL = all branches. start_time/end_time NULL = all day. The appointment slots endpoint offers no slot that overlaps a closure.';

-- ─── Kenya public holidays, 2026–2027 (fixed dates only) ────────────────────
--
-- Source: Public Holidays Act (Cap. 110) as amended. 10 October is
-- "Mazingira Day" since the 2024 amendment (formerly Utamaduni/Moi Day).
-- When a public holiday falls on a Sunday the following Monday is a public
-- holiday (s.3 of the Act); those substitute Mondays are included and marked
-- "(observed)". OWNER TO CONFIRM: whether branches actually close on public
-- holidays (many optical shops open); delete rows here or from the admin page.
--
-- NOT SEEDED: movable holidays. CONFIRM YEARLY and add from the admin page once
-- gazetted. Do not guess these dates:
--   * Good Friday and Easter Monday (date of Easter)
--   * Eid al-Fitr and Eid al-Adha (moon sighting; announced by gazette notice)
--   * Any one-off holiday declared by gazette notice (e.g. census day, national
--     mourning, inauguration).
--
-- Idempotent: a row is only inserted when no all-branch closure exists for
-- that date already.

insert into public.branch_closures (branch_id, closed_on, reason)
select null, v.closed_on, v.reason
  from (values
    -- 2026
    (date '2026-01-01', 'New Year''s Day'),
    (date '2026-05-01', 'Labour Day'),
    (date '2026-06-01', 'Madaraka Day'),
    (date '2026-10-10', 'Mazingira Day'),
    (date '2026-10-20', 'Mashujaa Day'),
    (date '2026-12-12', 'Jamhuri Day'),
    (date '2026-12-25', 'Christmas Day'),
    (date '2026-12-26', 'Boxing Day'),
    -- 2027
    (date '2027-01-01', 'New Year''s Day'),
    (date '2027-05-01', 'Labour Day'),
    (date '2027-06-01', 'Madaraka Day'),
    (date '2027-10-10', 'Mazingira Day'),
    (date '2027-10-11', 'Mazingira Day (observed)'),   -- 10 Oct 2027 is a Sunday
    (date '2027-10-20', 'Mashujaa Day'),
    (date '2027-12-12', 'Jamhuri Day'),
    (date '2027-12-13', 'Jamhuri Day (observed)'),     -- 12 Dec 2027 is a Sunday
    (date '2027-12-25', 'Christmas Day'),
    (date '2027-12-26', 'Boxing Day'),
    (date '2027-12-27', 'Boxing Day (observed)')       -- 26 Dec 2027 is a Sunday
  ) as v(closed_on, reason)
 where not exists (
   select 1 from public.branch_closures c
    where c.branch_id is null and c.closed_on = v.closed_on
 );
