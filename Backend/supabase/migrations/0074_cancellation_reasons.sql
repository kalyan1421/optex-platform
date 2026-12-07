-- 0074_cancellation_reasons.sql
--
-- SPEC-06 R8: cancellation reasons reported in admin analytics.
--
-- Until now a reason was free text in two places: `order_cancellation_requests.reason`
-- (customer, optional) and a line appended to `orders.notes` (admin direct
-- cancel). Free text cannot be counted, so R8 could not be built on it. This
-- adds a FIXED reason code beside the free text, on both the request and the
-- order, plus when/how the order was cancelled:
--
--   orders.cancel_reason_code   fixed set below (null = not given / legacy)
--   orders.cancel_reason_note   the free text that went with it
--   orders.cancel_source        customer_request | admin | system
--   orders.cancelled_at         stamped by trigger on the transition, so every
--                               path (API, expire_unpaid_order, SQL by hand)
--                               records it without each having to remember
--   order_cancellation_requests.reason_code
--
-- The code list is mirrored in `apps/api/src/modules/orders/cancellation-reasons.ts`.
-- A CHECK (not an enum) so adding a code later is a one-line constraint swap.
--
-- The unpaid-order expiry (0045's expire_unpaid_order) appends a
-- `payment_expired:` line to notes; the trigger recognises it and records
-- code payment_expired / source system, so that function is not touched.

alter table public.orders
  add column if not exists cancel_reason_code text,
  add column if not exists cancel_reason_note text,
  add column if not exists cancel_source text,
  add column if not exists cancelled_at timestamptz;

alter table public.order_cancellation_requests
  add column if not exists reason_code text;

do $$
declare
  v_codes text := $codes$(
    'changed_mind', 'ordered_by_mistake', 'wrong_size_or_style', 'found_better_price',
    'delivery_too_slow', 'payment_issue', 'prescription_issue', 'duplicate_order',
    'out_of_stock', 'customer_unreachable', 'suspected_fraud', 'payment_expired', 'other'
  )$codes$;
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_cancel_reason_code_check') then
    execute 'alter table public.orders add constraint orders_cancel_reason_code_check
             check (cancel_reason_code is null or cancel_reason_code in ' || v_codes || ')';
  end if;
  if not exists (select 1 from pg_constraint where conname = 'orders_cancel_source_check') then
    alter table public.orders add constraint orders_cancel_source_check
      check (cancel_source is null or cancel_source in ('customer_request', 'admin', 'system'));
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'order_cancellation_requests_reason_code_check'
  ) then
    execute 'alter table public.order_cancellation_requests
             add constraint order_cancellation_requests_reason_code_check
             check (reason_code is null or reason_code in ' || v_codes || ')';
  end if;
end
$$;

comment on column public.orders.cancel_reason_code is
  'SPEC-06 R8: fixed cancellation reason code (see the CHECK). Null = none given, or cancelled before 0074.';
comment on column public.orders.cancel_source is
  'Who cancelled: customer_request (an approved request), admin (direct cancel), system (unpaid expiry).';
comment on column public.orders.cancelled_at is
  'When the order moved to cancelled. Stamped by trigger orders_stamp_cancellation.';

create or replace function public.orders_stamp_cancellation()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    new.cancelled_at := coalesce(new.cancelled_at, now());
    -- 0045's expiry appends this marker; record it as a coded system reason.
    if new.cancel_reason_code is null
       and coalesce(new.notes, '') like '%payment_expired:%'
       and coalesce(old.notes, '') not like '%payment_expired:%' then
      new.cancel_reason_code := 'payment_expired';
      new.cancel_source := coalesce(new.cancel_source, 'system');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_stamp_cancellation on public.orders;
create trigger orders_stamp_cancellation
  before update of status on public.orders
  for each row
  execute function public.orders_stamp_cancellation();

-- ─── Backfill (best effort; history had no codes) ───────────────────────────
-- cancelled_at: the latest decision on an approved request, else updated_at.
update public.orders o
   set cancelled_at = coalesce(
         (select max(r.decided_at) from public.order_cancellation_requests r
           where r.order_id = o.id and r.status = 'approved'),
         o.updated_at)
 where o.status = 'cancelled' and o.cancelled_at is null;

update public.orders
   set cancel_reason_code = 'payment_expired', cancel_source = 'system'
 where status = 'cancelled' and cancel_reason_code is null
   and coalesce(notes, '') like '%payment_expired:%';

-- An approved customer request: source known, the free text kept as the note,
-- coded `other` only when the customer actually wrote something.
update public.orders o
   set cancel_source = 'customer_request',
       cancel_reason_note = coalesce(o.cancel_reason_note, r.reason),
       cancel_reason_code = coalesce(o.cancel_reason_code,
                                     case when nullif(trim(r.reason), '') is not null then 'other' end)
  from public.order_cancellation_requests r
 where r.order_id = o.id and r.status = 'approved'
   and o.status = 'cancelled' and o.cancel_source is null;

update public.orders
   set cancel_source = 'admin'
 where status = 'cancelled' and cancel_source is null
   and coalesce(notes, '') like '%Cancelled by admin%';

create index if not exists orders_cancelled_at_idx
  on public.orders (cancelled_at desc) where status = 'cancelled';
