-- ─────────────────────────────────────────────────────────────────────────────
-- 0098_order_status_history.sql — SPEC-12 A (order status history)
--
-- WHY
--   Order tracking had no record of WHEN an order reached each stage: the
--   storefront filled every stage date from `created_at`, so a customer saw
--   "dispatched 09:02" for an order placed at 09:02. Staff also had no record
--   of who moved an order, beyond the audit log.
--
-- WHAT
--   * `order_status_history`: one row per status an order enters, including
--     the initial status on insert (from_status null). RLS on, zero policies
--     (service-role only, the 0025 pattern); customers read it through the API.
--   * A trigger on `orders` writes it, so every writer is covered — the admin
--     status endpoint, payment confirmation, the expiry cron, cancellation —
--     without touching `place_order`.
--   * Actor: the trigger reads the transaction-local settings `app.actor_type`
--     / `app.actor_id` / `app.status_note`. Only an RPC can set them for the
--     same transaction as the write (each PostgREST call is its own
--     transaction), so the staff paths go through:
--       - `admin_set_order_status` (new) for the admin status endpoint;
--       - `cancel_order_and_restock` (re-created below, same signature) for
--         admin cancellation and approved cancellation requests.
--     Inserts with no setting are recorded as the ordering customer (checkout
--     is the only path that creates orders). Updates with no setting are
--     `system` (payment webhooks, the expiry cron).
--   * Backfill: one row per existing order at `created_at` (its initial
--     status: `received` for COD, else `pending_payment`), plus its current
--     status at `cancelled_at`/`updated_at` when different. Only orders with
--     no history yet, so re-running is a no-op.
--
-- Idempotent (if not exists / create or replace / drop trigger if exists).
-- Apply before deploying the API; the API falls back to a plain update when
-- `admin_set_order_status` is missing, and to no history when the table is.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists order_status_history (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references orders(id) on delete cascade,
  from_status order_status,
  to_status   order_status not null,
  changed_at  timestamptz not null default now(),
  actor_type  text not null default 'system'
              check (actor_type in ('customer', 'staff', 'system')),
  actor_id    uuid,
  note        text check (note is null or char_length(note) <= 500)
);

comment on table order_status_history is
  'SPEC-12 A: one row per status an order entered. Written by trigger only. actor_id is the auth user id (customer or staff); null for system.';

create index if not exists order_status_history_order_idx
  on order_status_history (order_id, changed_at);

alter table order_status_history enable row level security;
revoke all on order_status_history from anon, authenticated;

-- ── Trigger ─────────────────────────────────────────────────────────────────

create or replace function record_order_status_change()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_type  text := nullif(current_setting('app.actor_type', true), '');
  v_id    uuid;
  v_note  text := nullif(current_setting('app.status_note', true), '');
begin
  begin
    v_id := nullif(current_setting('app.actor_id', true), '')::uuid;
  exception when invalid_text_representation then
    v_id := null;
  end;

  if v_type is null or v_type not in ('customer', 'staff', 'system') then
    if tg_op = 'INSERT' then
      -- Checkout is the only path that creates orders: the customer placed it.
      v_type := 'customer';
      select c.auth_user_id into v_id from customers c where c.id = new.customer_id;
    else
      v_type := 'system';
      v_id := null;
    end if;
  end if;

  insert into order_status_history (order_id, from_status, to_status, changed_at, actor_type, actor_id, note)
  values (
    new.id,
    case when tg_op = 'INSERT' then null else old.status end,
    new.status,
    clock_timestamp(),
    v_type,
    case when v_type = 'system' then null else v_id end,
    left(v_note, 500)
  );
  return null;
end;
$$;

revoke all on function record_order_status_change() from public, anon, authenticated;

drop trigger if exists orders_status_history_ins on orders;
create trigger orders_status_history_ins
  after insert on orders
  for each row execute function record_order_status_change();

drop trigger if exists orders_status_history_upd on orders;
create trigger orders_status_history_upd
  after update of status on orders
  for each row
  when (old.status is distinct from new.status)
  execute function record_order_status_change();

-- ── Admin status change with actor ──────────────────────────────────────────
-- Conditional on p_expected (the status the API validated the transition
-- against), like the plain update it replaces: returns false when the order
-- moved in between, which the API answers with 409 ORDER_STATE_CHANGED.

create or replace function admin_set_order_status(
  p_order_id  uuid,
  p_expected  order_status,
  p_next      order_status,
  p_notes     text,
  p_actor_id  uuid,
  p_note      text default null
)
returns boolean
language plpgsql
security definer set search_path = public
as $$
declare
  v_count integer;
begin
  perform set_config('app.actor_type', 'staff', true);
  perform set_config('app.actor_id', coalesce(p_actor_id::text, ''), true);
  perform set_config('app.status_note', coalesce(p_note, ''), true);

  update orders
     set status = p_next,
         notes  = p_notes
   where id = p_order_id
     and status = p_expected;
  get diagnostics v_count = row_count;

  perform set_config('app.actor_type', '', true);
  perform set_config('app.actor_id', '', true);
  perform set_config('app.status_note', '', true);
  return v_count > 0;
end;
$$;

revoke all on function admin_set_order_status(uuid, order_status, order_status, text, uuid, text) from public, anon, authenticated;
grant execute on function admin_set_order_status(uuid, order_status, order_status, text, uuid, text) to service_role;

-- ── Cancellation records its staff actor ───────────────────────────────────
-- 0026's body, plus the actor settings. Same signature: no API change.

create or replace function cancel_order_and_restock(
  p_order_id   uuid,
  p_notes      text,
  p_actor_id   uuid,
  p_actor_role text
)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_order orders%rowtype;
begin
  select * into v_order from orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if v_order.status = 'cancelled' then
    raise exception 'order_already_cancelled';
  end if;

  perform set_config(
    'app.actor_type',
    case
      when p_actor_id is null then 'system'
      when p_actor_role = 'customer' then 'customer'
      else 'staff'
    end,
    true
  );
  perform set_config('app.actor_id', coalesce(p_actor_id::text, ''), true);

  update orders
  set status = 'cancelled',
      notes = coalesce(p_notes, notes)
  where id = p_order_id;

  perform set_config('app.actor_type', '', true);
  perform set_config('app.actor_id', '', true);

  perform restock_cancelled_order(p_order_id, p_actor_id, p_actor_role);
end;
$$;

revoke all on function cancel_order_and_restock(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function cancel_order_and_restock(uuid, text, uuid, text) to service_role;

-- ── Backfill ────────────────────────────────────────────────────────────────

insert into order_status_history (order_id, from_status, to_status, changed_at, actor_type, actor_id, note)
select o.id,
       null,
       case when o.payment_method = 'cod' then 'received'::order_status
            else 'pending_payment'::order_status end,
       o.created_at,
       'system',
       null,
       'Backfilled'
  from orders o
 where not exists (select 1 from order_status_history h where h.order_id = o.id);

insert into order_status_history (order_id, from_status, to_status, changed_at, actor_type, actor_id, note)
select o.id,
       h.to_status,
       o.status,
       greatest(
         o.created_at,
         case when o.status = 'cancelled' then coalesce(o.cancelled_at, o.updated_at)
              else o.updated_at end
       ),
       'system',
       null,
       'Backfilled'
  from orders o
  join order_status_history h on h.order_id = o.id
 where h.note = 'Backfilled'
   and h.from_status is null
   and h.to_status <> o.status
   and (select count(*) from order_status_history x where x.order_id = o.id) = 1;
