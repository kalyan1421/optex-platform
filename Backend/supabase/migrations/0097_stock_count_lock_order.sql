-- ─────────────────────────────────────────────────────────────────────────────
-- 0097_stock_count_lock_order.sql
--
-- Fixes `deadlock detected` (SQLSTATE 40P01) in `accept_stock_count`, seen as
-- a 500 from POST /admin/stock-counts/:id/accept in CI run 47890565749.
--
-- CAUSE
--   0033's body locked the counted products' inventory rows at the COUNT'S
--   branch only, then the serials, and then upserted inventory rows at every
--   branch holding those products (the reconcile step). Two accepts running
--   at the same time at branches A and B over shared products took
--   (P, A) then wanted (P, B), and (P, B) then wanted (P, A). Counts snapshot
--   every in-stock serial at their branch, so they share products routinely.
--
-- FIX
--   Take every lock up front in the order the rest of the schema already
--   uses: inventory rows by (product_id, branch_id) across all branches, then
--   product_serials by id. Behaviour is otherwise unchanged; the function body
--   below is 0033's with only the locking block replaced. The API also retries
--   the RPC on 40P01/40001 (StockCountsService), as a second line of defence
--   against lock cycles with paths outside this function.
--
-- Same signature, CREATE OR REPLACE: no API change, safe to apply before or
-- after the API deploy.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function accept_stock_count(
  p_count_id uuid,
  p_actor_id uuid,
  p_actor_role text
)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_count            stock_counts%rowtype;
  v_adjustment_id     uuid;
  v_missing           record;
  v_relocated         record;
  v_new                record;
  v_new_serial_id      uuid;
  v_has_adjustment_rows boolean := false;
begin
  select * into v_count from stock_counts where id = p_count_id for update;
  if not found then
    raise exception 'count_not_found';
  end if;
  if v_count.status <> 'in_progress' then
    raise exception 'count_already_resolved';
  end if;

  -- Lock order (0097). Every stock path in this schema takes `inventory`
  -- rows first, in (product_id, branch_id) order, and only then
  -- `product_serials` -- place_order/deduct_stock_fifo, post_grn, transfers
  -- and adjustments all do. This function used to lock only ITS OWN branch's
  -- inventory rows up front, then the serials (unordered), and then reach for
  -- other branches' inventory rows in the reconciling upsert at the bottom.
  -- Two counts accepted at once at different branches over shared products
  -- therefore each held their own branch's rows and waited for the other's:
  -- `deadlock detected` (40P01), a 500 in CI.
  --
  -- Now every inventory row the function can touch -- the counted products,
  -- at every branch, which is the set the upsert below derives -- is locked
  -- here in one ordered statement, then every serial the count references,
  -- ordered by id. The loops' own FOR UPDATE clauses re-take locks already
  -- held. Rows the upsert has to INSERT (a product with no row at a branch)
  -- are not covered; `seed_inventory_for_new_product` (0020) gives every
  -- product a row at every branch, so that is the rare case.
  perform 1
  from   inventory i
  where  i.product_id in (
      select coalesce(ps.product_id, sci.product_id)
      from   stock_count_items sci
      left join product_serials ps on ps.id = sci.serial_id
      where  sci.count_id = p_count_id
    )
  order  by i.product_id, i.branch_id
  for update of i;

  perform 1
  from   product_serials ps
  where  ps.id in (
      select sci.serial_id
      from   stock_count_items sci
      where  sci.count_id = p_count_id and sci.serial_id is not null
    )
  order  by ps.id
  for update of ps;

  -- Outcome 1: expected, not found — write off.
  for v_missing in
    select sci.serial_id, ps.product_id
    from   stock_count_items sci
    join   product_serials ps on ps.id = sci.serial_id
    where  sci.count_id = p_count_id and sci.expected and not sci.found
    for update of ps
  loop
    if not v_has_adjustment_rows then
      insert into stock_adjustments (branch_id, actor_user_id, notes)
      values (v_count.branch_id, p_actor_id, 'Stock count reconciliation — count ' || p_count_id)
      returning id into v_adjustment_id;
      v_has_adjustment_rows := true;
    end if;

    update product_serials set status = 'written_off', current_branch_id = null where id = v_missing.serial_id;

    insert into stock_adjustment_items (adjustment_id, serial_id, reason_code, direction)
    values (v_adjustment_id, v_missing.serial_id, 'count_correction', 'remove');

    insert into stock_ledger (
      serial_id, product_id, movement_type, from_branch_id, reference_type, reference_id, actor_user_id, actor_role
    ) values (
      v_missing.serial_id, v_missing.product_id, 'adjusted_out', v_count.branch_id, 'count', p_count_id, p_actor_id, p_actor_role
    );

  end loop;

  -- Outcome 2: found, not expected, serial already exists elsewhere — relocate.
  for v_relocated in
    select sci.serial_id, ps.product_id, ps.status as prior_status, ps.current_branch_id as prior_branch_id
    from   stock_count_items sci
    join   product_serials ps on ps.id = sci.serial_id
    where  sci.count_id = p_count_id and not sci.expected and sci.found and sci.serial_id is not null
    for update of ps
  loop
    update product_serials set status = 'in_stock', current_branch_id = v_count.branch_id where id = v_relocated.serial_id;

    insert into stock_ledger (serial_id, product_id, movement_type, from_branch_id, to_branch_id, reference_type, reference_id, actor_user_id, actor_role)
    values (
      v_relocated.serial_id, v_relocated.product_id, 'count_variance',
      case when v_relocated.prior_status = 'in_stock' then v_relocated.prior_branch_id else null end,
      v_count.branch_id, 'count', p_count_id, p_actor_id, p_actor_role
    );

  end loop;

  -- Outcome 3: found, not expected, never seen before — create.
  -- `sci.found` must stay qualified: bare `found` collides with plpgsql's own
  -- implicit FOUND variable and raises "column reference is ambiguous".
  for v_new in
    select sci.id as item_id, sci.product_id, sci.scanned_serial_number
    from   stock_count_items sci
    where  sci.count_id = p_count_id and not sci.expected and sci.found and sci.serial_id is null
  loop
    if v_new.product_id is null or v_new.scanned_serial_number is null then
      raise exception 'unresolved_unexpected_scan: %', v_new.item_id;
    end if;

    if not v_has_adjustment_rows then
      insert into stock_adjustments (branch_id, actor_user_id, notes)
      values (v_count.branch_id, p_actor_id, 'Stock count reconciliation — count ' || p_count_id)
      returning id into v_adjustment_id;
      v_has_adjustment_rows := true;
    end if;

    insert into product_serials (product_id, serial_number, status, current_branch_id, cost_price_kes, received_at)
    values (v_new.product_id, v_new.scanned_serial_number, 'in_stock', v_count.branch_id, null, now())
    returning id into v_new_serial_id;

    update stock_count_items set serial_id = v_new_serial_id where id = v_new.item_id;

    insert into stock_adjustment_items (adjustment_id, product_id, reason_code, direction)
    values (v_adjustment_id, v_new.product_id, 'found', 'add');

    insert into stock_ledger (
      serial_id, product_id, movement_type, to_branch_id, reference_type, reference_id, actor_user_id, actor_role
    ) values (
      v_new_serial_id, v_new.product_id, 'found', v_count.branch_id, 'count', p_count_id, p_actor_id, p_actor_role
    );

  end loop;

  -- ── Reconcile the inventory cache from the serials ────────────────────────
  -- The three loops above no longer touch `inventory` incrementally. They set
  -- `product_serials` -- the cache that `stock_ledger` backs -- and the count
  -- per (product, branch) is then DERIVED from it here.
  --
  -- Affected pairs are the union of three sets, and all three are needed:
  --   * the counted products at this count's own branch;
  --   * wherever those products' serials sit now (outcome 2 relocates a serial
  --     INTO this branch from another, so the other branch's count drops);
  --   * every branch that already holds an inventory row for those products,
  --     which is what lets a row fall to 0 -- a branch whose last serial was
  --     just written off has no surviving serial to rediscover it by.
  insert into inventory (product_id, branch_id, stock)
  with counted_products as (
    select distinct coalesce(ps.product_id, sci.product_id) as product_id
    from   stock_count_items sci
    left join product_serials ps on ps.id = sci.serial_id
    where  sci.count_id = p_count_id
      and  coalesce(ps.product_id, sci.product_id) is not null
  ),
  affected as (
    select cp.product_id, v_count.branch_id as branch_id from counted_products cp
    union
    select ps.product_id, ps.current_branch_id
    from   product_serials ps
    join   counted_products cp on cp.product_id = ps.product_id
    where  ps.current_branch_id is not null
    union
    select i.product_id, i.branch_id
    from   inventory i
    join   counted_products cp on cp.product_id = i.product_id
  )
  select a.product_id,
         a.branch_id,
         (select count(*)
          from   product_serials ps
          where  ps.product_id        = a.product_id
            and  ps.current_branch_id = a.branch_id
            and  ps.status            = 'in_stock')
  from   affected a
  on conflict (product_id, branch_id) do update
    set stock = excluded.stock, updated_at = now();

  update stock_counts set status = 'completed', completed_at = now() where id = p_count_id;
end;
$$;

revoke all on function accept_stock_count(uuid, uuid, text) from public, anon, authenticated;
grant execute on function accept_stock_count(uuid, uuid, text) to service_role;
