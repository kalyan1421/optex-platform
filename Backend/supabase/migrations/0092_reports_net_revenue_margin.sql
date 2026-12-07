-- ─────────────────────────────────────────────────────────────────────────────
-- 0092 — Reports: revenue net of refunds, plus cost of goods sold and gross
-- margin (CR-01 R3 remainder). Replaces 0062's two report functions.
--
-- WHAT COUNTS AS A SALE (changed from 0062). status IN ('processing',
-- 'dispatched','delivered') AND payment_status IN ('paid',
-- 'partially_refunded'). A partially refunded order is still a sale; a FULLY
-- refunded one is not (it stays in refunded_units, as before).
--
-- NET-OF-REFUNDS RULE. Refunds are booked against the sale they reverse, in
-- the period the ORDER was placed (not the date the money went back), so a
-- report for a closed period changes when a later refund is recorded. This
-- keeps revenue, units and margin on the same rows.
--   * Branch revenue = total_kes − refunded_kes per counted order.
--   * Product (line) revenue = quantity × unit_price × net factor, where the
--     net factor = 1 − refunded_kes / total_kes for a partially refunded order
--     (1 otherwise). The refund is spread across the order's lines in
--     proportion to their value — refunds are recorded per order, not per line.
--
-- COST OF GOODS SOLD. A unit's cost is product_serials.cost_price_kes (the
-- GRN unit cost, 0026), found through the stock_ledger 'sold' row that ties
-- the serial to the order line. Units with no known cost — opening stock,
-- adjustment "found" units, or orders placed before serial tracking — are
-- NEVER given a cost. The function reports how many sold units have a cost
-- (`costed_units`) and the net revenue of exactly those units
-- (`costed_revenue_kes`); the API computes margin on that subset only and
-- shows coverage = costed_units / units_sold. A partial refund does not reduce
-- COGS (the goods are not returned to stock).
--
-- Both functions keep 0062's signatures, security posture (STABLE, SECURITY
-- INVOKER, service_role only) and Africa/Nairobi half-open ranges.
-- ─────────────────────────────────────────────────────────────────────────────

drop function if exists public.report_product_sales(timestamptz, timestamptz, uuid);

create function public.report_product_sales(
  p_from timestamptz,
  p_to timestamptz,
  p_branch_id uuid default null
)
returns table (
  product_id uuid,
  sku text,
  name text,
  brand text,
  category_id uuid,
  category_name text,
  is_active boolean,
  price_kes numeric,
  units_sold bigint,
  revenue_kes numeric,
  order_count bigint,
  cancelled_units bigint,
  refunded_units bigint,
  current_stock bigint,
  last_sold_at timestamptz,
  costed_units bigint,
  costed_revenue_kes numeric,
  cogs_kes numeric
)
language sql
stable
set search_path = public
as $$
  with lines as (
    select
      oi.id as order_item_id,
      oi.product_id,
      oi.quantity,
      oi.unit_price_kes,
      o.id as order_id,
      o.status,
      o.payment_status::text as payment_status,
      (o.payment_status::text in ('paid', 'partially_refunded')
        and o.status in ('processing', 'dispatched', 'delivered')) as counted,
      case
        when o.payment_status::text = 'partially_refunded' and o.total_kes > 0
          then greatest(0, 1 - o.refunded_kes / o.total_kes)
        else 1
      end::numeric as net_factor
    from order_items oi
    join orders o on o.id = oi.order_id
    where o.created_at >= p_from
      and o.created_at < p_to
      and (p_branch_id is null or o.branch_id = p_branch_id)
  ),
  line_cost as (
    -- Known cost per counted order line, from the serials it consumed.
    select
      sl.reference_id as order_item_id,
      count(*) filter (where ps.cost_price_kes is not null)::bigint as costed_units,
      coalesce(sum(ps.cost_price_kes), 0)::numeric as cogs_kes
    from stock_ledger sl
    join product_serials ps on ps.id = sl.serial_id
    where sl.movement_type = 'sold'
      and sl.reference_type = 'order_item'
      and sl.reference_id in (select l.order_item_id from lines l where l.counted)
    group by sl.reference_id
  ),
  agg as (
    select
      l.product_id,
      coalesce(sum(l.quantity) filter (where l.counted), 0)::bigint as units_sold,
      coalesce(sum(l.quantity * l.unit_price_kes * l.net_factor) filter (where l.counted), 0)::numeric
        as revenue_kes,
      count(distinct l.order_id) filter (where l.counted)::bigint as order_count,
      -- A refunded order is reported as refunded, not also as cancelled.
      coalesce(sum(l.quantity) filter (
        where l.status = 'cancelled' and l.payment_status <> 'refunded'
      ), 0)::bigint as cancelled_units,
      coalesce(sum(l.quantity) filter (where l.payment_status = 'refunded'), 0)::bigint
        as refunded_units,
      coalesce(sum(least(coalesce(c.costed_units, 0), l.quantity)) filter (where l.counted), 0)::bigint
        as costed_units,
      coalesce(sum(
        least(coalesce(c.costed_units, 0), l.quantity) * l.unit_price_kes * l.net_factor
      ) filter (where l.counted), 0)::numeric as costed_revenue_kes,
      coalesce(sum(c.cogs_kes) filter (where l.counted), 0)::numeric as cogs_kes
    from lines l
    left join line_cost c on c.order_item_id = l.order_item_id
    group by l.product_id
  ),
  stock as (
    select i.product_id, coalesce(sum(i.stock), 0)::bigint as current_stock
    from inventory i
    where p_branch_id is null or i.branch_id = p_branch_id
    group by i.product_id
  ),
  last_sale as (
    select oi.product_id, max(o.created_at) as last_sold_at
    from order_items oi
    join orders o on o.id = oi.order_id
    where o.created_at < p_to
      and o.payment_status::text in ('paid', 'partially_refunded')
      and o.status in ('processing', 'dispatched', 'delivered')
      and (p_branch_id is null or o.branch_id = p_branch_id)
    group by oi.product_id
  )
  select
    p.id,
    p.sku,
    p.name,
    p.brand,
    p.category_id,
    c.name,
    p.is_active,
    p.price_kes,
    coalesce(a.units_sold, 0),
    round(coalesce(a.revenue_kes, 0), 2),
    coalesce(a.order_count, 0),
    coalesce(a.cancelled_units, 0),
    coalesce(a.refunded_units, 0),
    coalesce(s.current_stock, 0),
    ls.last_sold_at,
    coalesce(a.costed_units, 0),
    round(coalesce(a.costed_revenue_kes, 0), 2),
    round(coalesce(a.cogs_kes, 0), 2)
  from products p
  left join categories c on c.id = p.category_id
  left join agg a on a.product_id = p.id
  left join stock s on s.product_id = p.id
  left join last_sale ls on ls.product_id = p.id
  where p.is_active or a.product_id is not null
  order by p.name;
$$;

revoke all on function public.report_product_sales(timestamptz, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.report_product_sales(timestamptz, timestamptz, uuid)
  to service_role;

-- Same return type as 0062, so a plain replace.
create or replace function public.report_branch_revenue(
  p_from timestamptz,
  p_to timestamptz,
  p_conversion_days integer default 30
)
returns table (
  branch_id uuid,
  branch_name text,
  is_active boolean,
  revenue_kes numeric,
  order_count bigint,
  units bigint,
  cod_revenue_kes numeric,
  cod_orders bigint,
  online_revenue_kes numeric,
  online_orders bigint,
  appointments bigint,
  appointments_completed bigint,
  converted_appointments bigint
)
language sql
stable
set search_path = public
as $$
  with counted as (
    -- Net of recorded refunds (see header).
    select o.id, o.branch_id, (o.total_kes - o.refunded_kes) as net_kes, o.payment_method
    from orders o
    where o.created_at >= p_from
      and o.created_at < p_to
      and o.payment_status::text in ('paid', 'partially_refunded')
      and o.status in ('processing', 'dispatched', 'delivered')
  ),
  order_units as (
    select oi.order_id, sum(oi.quantity)::bigint as q
    from order_items oi
    join counted c on c.id = oi.order_id
    group by oi.order_id
  ),
  per_branch as (
    select
      c.branch_id,
      coalesce(sum(c.net_kes), 0)::numeric as revenue_kes,
      count(*)::bigint as order_count,
      coalesce(sum(u.q), 0)::bigint as units,
      coalesce(sum(c.net_kes) filter (where c.payment_method = 'cod'), 0)::numeric as cod_revenue_kes,
      count(*) filter (where c.payment_method = 'cod')::bigint as cod_orders,
      coalesce(sum(c.net_kes) filter (where c.payment_method is distinct from 'cod'), 0)::numeric
        as online_revenue_kes,
      count(*) filter (where c.payment_method is distinct from 'cod')::bigint as online_orders
    from counted c
    left join order_units u on u.order_id = c.id
    group by c.branch_id
  ),
  appts as (
    select
      a.branch_id,
      count(*)::bigint as appointments,
      count(*) filter (where a.status = 'completed')::bigint as appointments_completed,
      count(*) filter (where exists (
        select 1
        from orders o
        where o.customer_id = a.customer_id
          and o.payment_status::text in ('paid', 'partially_refunded')
          and o.status in ('processing', 'dispatched', 'delivered')
          and o.created_at >= date_trunc('day', a.scheduled_at)
          and o.created_at < a.scheduled_at + make_interval(days => greatest(p_conversion_days, 0))
      ))::bigint as converted_appointments
    from appointments a
    where a.scheduled_at >= p_from
      and a.scheduled_at < p_to
      and a.status <> 'cancelled'
    group by a.branch_id
  )
  select
    b.id,
    b.name,
    b.is_active,
    coalesce(pb.revenue_kes, 0),
    coalesce(pb.order_count, 0),
    coalesce(pb.units, 0),
    coalesce(pb.cod_revenue_kes, 0),
    coalesce(pb.cod_orders, 0),
    coalesce(pb.online_revenue_kes, 0),
    coalesce(pb.online_orders, 0),
    coalesce(ap.appointments, 0),
    coalesce(ap.appointments_completed, 0),
    coalesce(ap.converted_appointments, 0)
  from branches b
  left join per_branch pb on pb.branch_id = b.id
  left join appts ap on ap.branch_id = b.id
  where b.is_active or pb.branch_id is not null or ap.branch_id is not null
  union all
  select
    null::uuid,
    'Unattributed',
    true,
    pb.revenue_kes,
    pb.order_count,
    pb.units,
    pb.cod_revenue_kes,
    pb.cod_orders,
    pb.online_revenue_kes,
    pb.online_orders,
    0::bigint,
    0::bigint,
    0::bigint
  from per_branch pb
  where pb.branch_id is null;
$$;

revoke all on function public.report_branch_revenue(timestamptz, timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.report_branch_revenue(timestamptz, timestamptz, integer)
  to service_role;
