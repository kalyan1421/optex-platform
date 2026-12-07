-- ─────────────────────────────────────────────────────────────────────────────
-- 0083_optometrist_availability.sql
--
-- R5 clinic follow-ups, part 2: per-optometrist weekly working pattern per
-- branch, and leave / off dates.
--
-- HOW BOOKING USES IT (AppointmentsService + appointments/doctor-availability.ts)
--   * A branch with NO schedule rows keeps today's rule: slots come from the
--     branch opening hours (0015/0072/0079) only.
--   * Once any schedule row exists for a branch, a slot is offered only when
--     at least one optometrist works the whole slot that weekday and is not
--     on leave that date (or, when the customer picked one, that optometrist
--     works it, is not on leave and is not already booked in it).
--   Branch hours, breaks and capacity still apply on top.
--
-- Times are `HH:MM` text, the same representation as `branches.hours`, so the
-- slot code compares like with like. Weekdays use the same keys (mon..sun).
-- Both tables: RLS on, no policies — reached only through the API.
-- ─────────────────────────────────────────────────────────────────────────────

set search_path = public;

create table if not exists optometrist_schedules (
  id             uuid primary key default gen_random_uuid(),
  optometrist_id uuid not null references auth.users(id) on delete cascade,
  branch_id      uuid not null references branches(id) on delete cascade,
  weekday        text not null check (weekday in ('mon','tue','wed','thu','fri','sat','sun')),
  start_time     text not null check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time       text not null check (end_time   ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  created_at     timestamptz not null default now(),
  constraint optometrist_schedules_window check (start_time < end_time),
  constraint optometrist_schedules_unique unique (optometrist_id, branch_id, weekday, start_time)
);

create index if not exists optometrist_schedules_branch_idx
  on optometrist_schedules (branch_id, weekday);

comment on table optometrist_schedules is
  'Weekly working pattern of an optometrist at a branch (0083). Once a branch has any row, booking slots require a working optometrist.';

create table if not exists optometrist_leave (
  id             uuid primary key default gen_random_uuid(),
  optometrist_id uuid not null references auth.users(id) on delete cascade,
  start_date     date not null,
  end_date       date not null,
  reason         text check (reason is null or char_length(reason) <= 200),
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  constraint optometrist_leave_range check (end_date >= start_date)
);

create index if not exists optometrist_leave_lookup_idx
  on optometrist_leave (optometrist_id, start_date, end_date);

comment on table optometrist_leave is
  'Leave / off dates of an optometrist, inclusive range (0083). Overrides the weekly pattern.';

alter table optometrist_schedules enable row level security;
alter table optometrist_leave     enable row level security;
