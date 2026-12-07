-- ─────────────────────────────────────────────────────────────────────────────
-- 0093 — Purchase orders (wave 4, ops & finance).
--
-- 0026 left GRNs standalone ("client confirmed POs out of scope"). The owner
-- now wants them: an inventory manager raises a PO to a supplier (lines:
-- product, quantity, expected unit cost), sends it, and later GRNs received
-- against it fill in the received quantities.
--
-- STATES  draft → sent → partially_received → received
--         draft | sent | partially_received → cancelled
-- `draft → sent` and cancellation are staff actions (API). The two receipt
-- states are DERIVED from the lines when a linked GRN is posted, by the
-- trigger below, inside post_grn's transaction — so stock and PO quantities
-- can never disagree. The same rules are mirrored, unit-tested, in
-- apps/api/src/modules/ops/purchase-order-state.ts.
--
-- RECEIPT ALLOCATION. A posted GRN's units are matched to PO lines by
-- product, filling the earliest line first. Units beyond what was ordered are
-- added to that product's last line (over-receipt is recorded, not refused —
-- the goods physically arrived). A GRN product that is not on the PO is not
-- tracked against it. Posting against a PO that is not `sent` or
-- `partially_received` aborts the post.
--
-- Permissions: reuses `inventory.receive` (inventory_manager, super_admin).
-- ─────────────────────────────────────────────────────────────────────────────

create sequence if not exists po_number_seq start 1;
create or replace function public.generate_po_number()
returns text language sql as $$
  select 'PO-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('po_number_seq')::text, 6, '0');
$$;

create table if not exists public.purchase_orders (
  id            uuid primary key default gen_random_uuid(),
  po_number     text not null unique default public.generate_po_number(),
  supplier_id   uuid not null references public.suppliers(id) on delete restrict,
  -- Branch the goods are expected at. Optional: a GRN names its own branch.
  branch_id     uuid references public.branches(id) on delete restrict,
  status        text not null default 'draft'
                  check (status in ('draft', 'sent', 'partially_received', 'received', 'cancelled')),
  expected_at   date,
  notes         text check (notes is null or char_length(notes) <= 2000),
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 500),
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  sent_at       timestamptz,
  received_at   timestamptz,
  cancelled_at  timestamptz
);

comment on table public.purchase_orders is
  'Purchase order to a supplier (0093). Receipt states are derived from GRNs posted against it.';

create table if not exists public.purchase_order_items (
  id                     uuid primary key default gen_random_uuid(),
  purchase_order_id      uuid not null references public.purchase_orders(id) on delete cascade,
  product_id             uuid not null references public.products(id) on delete restrict,
  quantity_ordered       int not null check (quantity_ordered > 0),
  quantity_received      int not null default 0 check (quantity_received >= 0),
  expected_unit_cost_kes numeric(10,2) not null check (expected_unit_cost_kes >= 0),
  created_at             timestamptz not null default now()
);

create index if not exists purchase_orders_supplier_idx on public.purchase_orders(supplier_id);
create index if not exists purchase_orders_status_idx on public.purchase_orders(status, created_at desc);
create index if not exists purchase_order_items_po_idx on public.purchase_order_items(purchase_order_id);

alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;

alter table public.goods_received_notes
  add column if not exists purchase_order_id uuid references public.purchase_orders(id) on delete set null;
create index if not exists goods_received_notes_po_idx on public.goods_received_notes(purchase_order_id);

comment on column public.goods_received_notes.purchase_order_id is
  'PO this delivery is received against (0093). Posting the GRN updates the PO''s received quantities.';

-- ─── apply a posted GRN to its PO ────────────────────────────────────────────
create or replace function public.apply_grn_to_purchase_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_po      purchase_orders%rowtype;
  v_receipt record;
  v_line    record;
  v_left    int;
  v_take    int;
  v_last_id uuid;
  v_all     boolean;
  v_any     boolean;
begin
  select * into v_po from purchase_orders where id = new.purchase_order_id for update;
  if not found then
    return new;
  end if;
  if v_po.status not in ('sent', 'partially_received') then
    raise exception 'purchase_order_not_receivable';
  end if;

  for v_receipt in
    select gi.product_id, sum(gi.quantity_ordered)::int as qty
    from goods_received_items gi
    where gi.grn_id = new.id
    group by gi.product_id
  loop
    v_left := v_receipt.qty;
    v_last_id := null;
    for v_line in
      select id, quantity_ordered, quantity_received
      from purchase_order_items
      where purchase_order_id = v_po.id and product_id = v_receipt.product_id
      order by created_at, id
      for update
    loop
      v_last_id := v_line.id;
      v_take := least(v_left, greatest(v_line.quantity_ordered - v_line.quantity_received, 0));
      if v_take > 0 then
        update purchase_order_items set quantity_received = quantity_received + v_take
         where id = v_line.id;
        v_left := v_left - v_take;
      end if;
    end loop;
    if v_left > 0 and v_last_id is not null then
      update purchase_order_items set quantity_received = quantity_received + v_left
       where id = v_last_id;
    end if;
  end loop;

  select bool_and(quantity_received >= quantity_ordered), bool_or(quantity_received > 0)
    into v_all, v_any
    from purchase_order_items
   where purchase_order_id = v_po.id;

  update purchase_orders
     set status = case
           when coalesce(v_all, false) then 'received'
           when coalesce(v_any, false) then 'partially_received'
           else status
         end,
         received_at = case when coalesce(v_all, false) then now() else received_at end,
         updated_at = now()
   where id = v_po.id;

  return new;
end;
$$;

drop trigger if exists goods_received_notes_apply_po on public.goods_received_notes;
create trigger goods_received_notes_apply_po
  after update of status on public.goods_received_notes
  for each row
  when (old.status = 'draft' and new.status = 'posted' and new.purchase_order_id is not null)
  execute function public.apply_grn_to_purchase_order();

revoke all on function public.apply_grn_to_purchase_order() from public, anon, authenticated;
