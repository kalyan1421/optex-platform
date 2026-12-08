-- ─────────────────────────────────────────────────────────────────────────────
-- 0100 — Branch costs for the branch P&L (SPEC-12 C).
--
-- One row per cost the owner or accountant records against a branch:
--   * kind 'capex' — a one-off investment (fit-out, equipment). Counts towards
--     "capex to date" from `incurred_on`. Never recurring.
--   * kind 'opex'  — an operating cost. Either one-off (counted on
--     `incurred_on`) or `recurring_monthly` (rent, salaries): the amount is a
--     MONTHLY amount, charged from `incurred_on` until `ends_on` (inclusive;
--     null = still running) and pro-rated by day in a report range (each day
--     costs amount ÷ days in that calendar month).
--
-- The P&L maths lives in the API (apps/api/src/modules/reports/pnl-math.ts),
-- not here: this table only stores what was entered. Nothing is seeded — the
-- owner's figures are an open question (SPEC-12), and the report shows
-- "no cost data" until they are entered.
--
-- Service-role only (RLS on, zero policies), like the 0025 tables: the admin
-- panel reaches it through the API.
--
-- Permission `finance.costs` (manage costs, read the P&L): super_admin and
-- accountant. Idempotent.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.branch_costs (
  id                uuid primary key default gen_random_uuid(),
  branch_id         uuid not null references public.branches (id) on delete cascade,
  kind              text not null check (kind in ('capex', 'opex')),
  category          text not null check (char_length(btrim(category)) between 1 and 60),
  amount_kes        numeric(14,2) not null check (amount_kes >= 0),
  incurred_on       date not null,
  recurring_monthly boolean not null default false,
  ends_on           date,
  note              text check (note is null or char_length(note) <= 500),
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint branch_costs_recurring_is_opex check (not recurring_monthly or kind = 'opex'),
  constraint branch_costs_ends_on_recurring check (ends_on is null or recurring_monthly),
  constraint branch_costs_ends_after_start check (ends_on is null or ends_on >= incurred_on)
);

create index if not exists branch_costs_branch_idx
  on public.branch_costs (branch_id, incurred_on);

alter table public.branch_costs enable row level security;

comment on table public.branch_costs is
  'Capex and opex entered per branch for the branch P&L (0100, SPEC-12 C). recurring_monthly opex is a monthly amount from incurred_on to ends_on, pro-rated by day.';
comment on column public.branch_costs.amount_kes is
  'KES. For recurring_monthly rows, the amount per calendar month.';
comment on column public.branch_costs.ends_on is
  'Last day a recurring_monthly cost applies (inclusive); null = still running.';

insert into public.permissions (id, description) values
  ('finance.costs', 'Record branch capex/opex and read the branch P&L, ROI and break-even.')
on conflict (id) do nothing;

insert into public.role_permissions (role_id, permission_id) values
  ('super_admin', 'finance.costs'),
  ('accountant',  'finance.costs')
on conflict do nothing;
