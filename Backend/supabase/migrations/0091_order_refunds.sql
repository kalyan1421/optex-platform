-- ─────────────────────────────────────────────────────────────────────────────
-- 0091 — Manual refund records (wave 4, ops & finance).
--
-- POLICY. Optex does not refund automatically: nothing here calls M-Pesa or
-- Pesapal. When the business decides to give money back (M-Pesa reversal,
-- bank transfer, cash at the counter) staff RECORD that it happened: amount,
-- method, the external reference, a note and when it was paid.
--
--   order_refunds        one row per refund paid out. Append-only.
--   orders.refunded_kes  running total of those rows, kept by
--                        record_order_refund() in the same transaction, so
--                        lists, exports and reports need no join.
--
-- STATUS MATH (mirrored in apps/api/src/modules/ops/refund-math.ts, which is
-- unit-tested):
--   * only an order whose payment_status is `paid` or `partially_refunded`
--     can be refunded (money must have been taken);
--   * refunded_kes + amount may not exceed total_kes;
--   * when the new total reaches total_kes the order becomes `refunded`,
--     otherwise `partially_refunded` (0090).
-- The order row is locked, so two staff recording at once cannot overshoot.
--
-- payment_status is compared and set as text, so this file does not need
-- 0090's new label at parse time.
--
-- Permission `payments.refund` (super_admin, accountant). The API writes an
-- audit_log row for every refund.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.orders
  add column if not exists refunded_kes numeric(12,2) not null default 0
    check (refunded_kes >= 0);

comment on column public.orders.refunded_kes is
  'Sum of order_refunds.amount_kes for this order. Maintained by record_order_refund() (0091). Reports subtract it from revenue.';

create table if not exists public.order_refunds (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null references public.orders(id) on delete restrict,
  amount_kes       numeric(12,2) not null check (amount_kes > 0),
  method           text not null check (method in ('mpesa', 'bank', 'cash')),
  reference        text check (reference is null or char_length(reference) <= 120),
  note             text check (note is null or char_length(note) <= 1000),
  refunded_at      timestamptz not null,
  recorded_by      uuid references auth.users(id) on delete set null,
  recorded_by_role text,
  created_at       timestamptz not null default now()
);

comment on table public.order_refunds is
  'Manual refunds paid outside the system (no automatic refunds: Optex policy). Append-only; written only by record_order_refund().';

create index if not exists order_refunds_order_idx on public.order_refunds(order_id);
create index if not exists order_refunds_refunded_at_idx on public.order_refunds(refunded_at desc);

-- Service-role only, like every staff-side table since 0025.
alter table public.order_refunds enable row level security;

create or replace function public.record_order_refund(
  p_order_id    uuid,
  p_amount_kes  numeric,
  p_method      text,
  p_reference   text,
  p_note        text,
  p_refunded_at timestamptz,
  p_actor_id    uuid,
  p_actor_role  text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order     record;
  v_new_total numeric(12,2);
  v_status    text;
  v_refund_id uuid;
begin
  select id, total_kes, refunded_kes, payment_status::text as payment_status
    into v_order
    from orders
   where id = p_order_id
   for update;
  if not found then
    raise exception 'order_not_found';
  end if;

  if v_order.payment_status not in ('paid', 'partially_refunded') then
    raise exception 'order_not_refundable';
  end if;

  if p_amount_kes is null or p_amount_kes <= 0 then
    raise exception 'invalid_refund_amount';
  end if;

  if p_method is null or p_method not in ('mpesa', 'bank', 'cash') then
    raise exception 'invalid_refund_method';
  end if;

  v_new_total := round(v_order.refunded_kes + p_amount_kes, 2);
  if v_new_total > v_order.total_kes then
    raise exception 'refund_exceeds_balance';
  end if;

  v_status := case
    when v_new_total >= v_order.total_kes then 'refunded'
    else 'partially_refunded'
  end;

  insert into order_refunds (
    order_id, amount_kes, method, reference, note, refunded_at, recorded_by, recorded_by_role
  ) values (
    p_order_id, round(p_amount_kes, 2), p_method, nullif(trim(p_reference), ''),
    nullif(trim(p_note), ''), coalesce(p_refunded_at, now()), p_actor_id, p_actor_role
  )
  returning id into v_refund_id;

  update orders
     set refunded_kes = v_new_total,
         payment_status = v_status::payment_status,
         updated_at = now()
   where id = p_order_id;

  return jsonb_build_object(
    'refund_id', v_refund_id,
    'refunded_kes', v_new_total,
    'payment_status', v_status
  );
end;
$$;

revoke all on function public.record_order_refund(uuid, numeric, text, text, text, timestamptz, uuid, text)
  from public, anon, authenticated;
grant execute on function public.record_order_refund(uuid, numeric, text, text, text, timestamptz, uuid, text)
  to service_role;

insert into public.permissions (id, description) values
  ('payments.refund', 'Record a manual refund (M-Pesa, bank or cash) against an order. No automatic refunds.')
on conflict (id) do nothing;

insert into public.role_permissions (role_id, permission_id) values
  ('super_admin', 'payments.refund'),
  ('accountant',  'payments.refund')
on conflict do nothing;
