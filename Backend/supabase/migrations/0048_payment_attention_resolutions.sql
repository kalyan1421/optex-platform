-- ─────────────────────────────────────────────────────────────────────────────
-- 0048_payment_attention_resolutions.sql
--
-- Launch-readiness sprint C6: the admin "payments needing attention" list
-- (paid-and-cancelled orders, late payments, reversals) was read-only, so an
-- item stayed on it forever even after someone dealt with it. A resolution
-- records the decision (`refunded_manually` | `no_action`), who made it and
-- why; the list hides resolved items. Nothing here moves money.
--
-- One resolution per item: per transaction when the item is a transaction,
-- otherwise per order. A double submit therefore fails the unique index and
-- the API answers 409.
--
-- Service-role only (RLS on, no policies) — like audit_log, the admin panel
-- reaches it through the API's PermissionsGuard (`payments.reconcile`).
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists payment_attention_resolutions (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid references orders(id) on delete set null,
  transaction_id uuid,
  provider       text check (provider is null or provider in ('mpesa', 'pesapal')),
  outcome        text not null check (outcome in ('refunded_manually', 'no_action')),
  note           text not null check (length(btrim(note)) between 3 and 1000),
  resolved_by    uuid references auth.users(id) on delete set null,
  resolved_at    timestamptz not null default now(),
  check (order_id is not null or transaction_id is not null)
);

create unique index if not exists payment_attention_resolutions_tx_uniq
  on payment_attention_resolutions (transaction_id)
  where transaction_id is not null;

create unique index if not exists payment_attention_resolutions_order_uniq
  on payment_attention_resolutions (order_id)
  where transaction_id is null;

alter table payment_attention_resolutions enable row level security;

comment on table payment_attention_resolutions is
  'C6: admin decisions on payments needing attention. Written by the API only.';
