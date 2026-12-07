-- ─────────────────────────────────────────────────────────────────────────────
-- 0096 — Resolving a payments-attention item is one transaction.
--
-- POST /admin/payments/attention/resolve with outcome `refunded_manually`
-- used to make two separate PostgREST calls: insert the
-- payment_attention_resolutions row (0048), then set the order's
-- payment_status to `refunded`. If the second call failed, the item was
-- already hidden from the attention list as resolved while the order still
-- counted as paid revenue, and nothing would show it again.
--
-- resolve_payment_attention() does both under one transaction, the same
-- pattern as record_order_refund() (0091). Validation that needs the
-- attention list (is the item on it? does the transaction belong to the
-- order?) stays in PaymentsService; this function only writes.
--
-- Errors keep their meaning for the API: a second resolution of the same item
-- still fails 0048's unique indexes with 23505 (answered 409
-- ALREADY_RESOLVED), and the note check still raises 23514.
--
-- Called with p_outcome NULL it writes nothing and returns NULL: that is the
-- readiness probe (/api/health/ready reports '0096' when the function is
-- missing).
--
-- payment_status is set as text, the same as 0091, so this file does not
-- depend on enum labels at parse time.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.resolve_payment_attention(
  p_order_id       uuid,
  p_transaction_id uuid,
  p_provider       text,
  p_outcome        text,
  p_note           text,
  p_actor_id       uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row payment_attention_resolutions%rowtype;
begin
  -- Readiness probe: nothing to resolve.
  if p_outcome is null then
    return null;
  end if;

  if p_order_id is not null then
    -- Lock the order first, so the status change and the resolution land
    -- together even if staff resolve and refund the same order at once.
    perform 1 from orders where id = p_order_id for update;
    if not found then
      raise exception 'order_not_found';
    end if;
  end if;

  insert into payment_attention_resolutions (
    order_id, transaction_id, provider, outcome, note, resolved_by
  ) values (
    p_order_id, p_transaction_id, p_provider, p_outcome, btrim(p_note), p_actor_id
  )
  returning * into v_row;

  if p_outcome = 'refunded_manually' and p_order_id is not null then
    update orders
       set payment_status = 'refunded'::text::payment_status
     where id = p_order_id;
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'order_id', v_row.order_id,
    'transaction_id', v_row.transaction_id,
    'outcome', v_row.outcome,
    'resolved_at', v_row.resolved_at
  );
end;
$$;

revoke all on function public.resolve_payment_attention(uuid, uuid, text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.resolve_payment_attention(uuid, uuid, text, text, text, uuid)
  to service_role;
