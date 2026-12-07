-- 0075_customer_notes.sql
--
-- Wave 3 (admin-ops): staff notes on a customer, shown on the admin
-- Customer 360 page ("prefers WhatsApp", "collecting for her father", ...).
--
-- Internal only: never returned to the customer, never on the storefront.
-- Service-role only (RLS on, zero policies), like the 0025 tables — the
-- admin panel never reads Postgres directly.
--
-- Account deletion (0046 / C1): notes are personal data about the customer, so
-- they cascade with the customer row. The C1 flow anonymises rather than
-- deletes the row, so the API's deletion path should also clear them; until it
-- does, `ON DELETE CASCADE` covers a hard delete.

create table if not exists public.customer_notes (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references public.customers (id) on delete cascade,
  body          text not null check (char_length(body) between 1 and 2000),
  author_id     uuid references auth.users (id) on delete set null,
  author_name   text,
  created_at    timestamptz not null default now()
);

create index if not exists customer_notes_customer_idx
  on public.customer_notes (customer_id, created_at desc);

alter table public.customer_notes enable row level security;

comment on table public.customer_notes is
  'Internal staff notes on a customer (admin Customer 360). Never shown to the customer.';

insert into public.permissions (id, description) values
  ('customers.notes', 'Add internal notes to a customer''s record.')
on conflict (id) do nothing;

insert into public.role_permissions (role_id, permission_id) values
  ('super_admin',    'customers.notes'),
  ('branch_manager', 'customers.notes'),
  ('branch_staff',   'customers.notes')
on conflict do nothing;
