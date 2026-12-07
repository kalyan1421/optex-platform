-- ─────────────────────────────────────────────────────────────────────────────
-- 0045_unpaid_order_expiry.sql
--
-- Launch-readiness sprint C5: unpaid orders expire.
--
-- CONTEXT
--   `place_order` deducts stock the moment an M-Pesa/Pesapal order is placed
--   (0020), and the order then sits in `pending_payment` until a payment
--   confirms it. Nothing ever ended that wait, so an abandoned checkout held
--   its frames off sale forever — and anyone could take a product off the shelf
--   by checking out and never paying.
--
-- WHAT THIS ADDS
--   `expire_unpaid_order(order, ttl)` cancels ONE order and returns its stock,
--   in one transaction, if and only if it is still unpaid and older than the
--   TTL. The API's expiry cron (leader-elected, `modules/cron`) picks the
--   candidates and calls this per order, so one bad row cannot abort a sweep.
--
-- WHY A LOCKING FUNCTION, NOT `cancel_order_and_restock`
--   That function cancels whatever it is given. Between the cron reading a
--   candidate and cancelling it, a payment can land and move the order to
--   `processing` — cancelling then would throw away a paid order. Here the
--   row is locked (`FOR UPDATE`) and every condition re-checked under the lock.
--   `PaymentsService.creditOrder` updates `WHERE status = 'pending_payment'`,
--   so whichever commits first wins and the other is a no-op: a payment that
--   arrives after expiry is recorded and listed for an admin (C5), never
--   applied to a cancelled order whose stock may already be resold.
--
--   It also skips an order with a payment attempt younger than two minutes on
--   either rail: the customer may be typing their PIN right now.
--
--   Cash-on-delivery orders (C8) are placed as `received`, so they never match;
--   `payment_method <> 'cod'` says so explicitly.
--
-- Idempotent: CREATE OR REPLACE / IF NOT EXISTS throughout.
-- ─────────────────────────────────────────────────────────────────────────────

create index if not exists orders_pending_payment_created_idx
  on orders (created_at)
  where status = 'pending_payment';

create or replace function expire_unpaid_order(
  p_order_id    uuid,
  p_ttl_minutes integer
)
returns boolean
language plpgsql
security definer set search_path = public
as $$
declare
  v_order orders%rowtype;
begin
  select * into v_order from orders where id = p_order_id for update;
  if not found then
    return false;
  end if;

  if v_order.status <> 'pending_payment'
     or v_order.payment_status = 'paid'
     or v_order.payment_method = 'cod'
     or v_order.created_at > now() - make_interval(mins => p_ttl_minutes) then
    return false;
  end if;

  if exists (
       select 1 from mpesa_transactions
        where order_id = p_order_id and status = 'pending'
          and received_at > now() - interval '2 minutes')
     or exists (
       select 1 from pesapal_transactions
        where order_id = p_order_id and status = 'pending'
          and received_at > now() - interval '2 minutes') then
    return false;
  end if;

  update orders
     set status = 'cancelled',
         notes  = concat_ws(E'\n', nullif(notes, ''),
                  'payment_expired: not paid within ' || p_ttl_minutes || ' minutes')
   where id = p_order_id;

  -- System action: no human actor, so the ledger rows carry a null actor.
  perform restock_cancelled_order(p_order_id, null, 'system');
  return true;
end;
$$;

comment on function expire_unpaid_order(uuid, integer) is
  'C5: cancels an unpaid order older than the TTL and returns its stock, re-checked under a row lock. Called by the API expiry cron.';

revoke all on function expire_unpaid_order(uuid, integer) from public, anon, authenticated;
grant execute on function expire_unpaid_order(uuid, integer) to service_role;
