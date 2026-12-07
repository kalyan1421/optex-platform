-- ─────────────────────────────────────────────────────────────────────────────
-- 0057_expiry_pesapal_grace.sql
--
-- Review fix (b7debde #8): `expire_unpaid_order` (0045) spares an order with a
-- payment attempt younger than two minutes. Right for M-Pesa (an STK prompt
-- times out on the handset in about a minute), far too short for Pesapal: the
-- customer is on Pesapal's hosted card page, possibly through 3-D Secure, and
-- can easily take ten minutes. Expiring under them cancels an order they are
-- about to pay for (and the payment then lands as a late payment).
--
-- Adds `p_pesapal_grace_minutes` (default 15, floor 2). The API passes its
-- `PESAPAL_ATTEMPT_GRACE_MINUTES` constant; the old two-argument form is
-- dropped so a call without the new argument (an API deployed before this
-- migration) still resolves unambiguously, to the default.
--
-- M-Pesa keeps its two minutes. Body otherwise identical to 0045.
-- ─────────────────────────────────────────────────────────────────────────────

drop function if exists expire_unpaid_order(uuid, integer);

create or replace function expire_unpaid_order(
  p_order_id              uuid,
  p_ttl_minutes           integer,
  p_pesapal_grace_minutes integer default 15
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
          and received_at > now() - make_interval(mins => greatest(coalesce(p_pesapal_grace_minutes, 15), 2))) then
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

comment on function expire_unpaid_order(uuid, integer, integer) is
  'C5 (+0057 Pesapal grace): cancels an unpaid order older than the TTL and returns its stock, re-checked under a row lock. Called by the API expiry cron.';

revoke all on function expire_unpaid_order(uuid, integer, integer) from public, anon, authenticated;
grant execute on function expire_unpaid_order(uuid, integer, integer) to service_role;
