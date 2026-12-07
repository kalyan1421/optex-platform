-- ─────────────────────────────────────────────────────────────────────────────
-- 0062 — CR-01 R3 (product analysis) + R4 (branch revenue ranking) reports.
--
-- Two read-only, set-returning SQL functions that do the GROUP BY in Postgres
-- (the Supabase JS client cannot), plus a new `reports.read` permission.
--
-- WHAT COUNTS AS A SALE. Identical to the dashboard/analytics endpoints
-- (admin-metrics.service.ts PAID_ORDER_STATUSES): payment_status = 'paid' AND
-- status IN ('processing','dispatched','delivered'). Keeping one definition
-- means the Reports pages and the Analytics page never disagree on revenue. A
-- consequence worth knowing: a COD order counts once the cash is marked
-- collected and it has moved past `received`.
--
-- RANGES are half-open, [p_from, p_to). The API turns the admin's inclusive
-- calendar dates into Africa/Nairobi midnights before calling.
--
-- PRODUCT revenue is line revenue (quantity × unit_price_kes: the catalogue
-- price, plus the lens price since 0059, EXCLUDING VAT and before any promo
-- discount; place_order adds 16% VAT on top of the discounted subtotal).
-- [Comment corrected in wave 4; it used to say "VAT-inclusive", which it is
-- not.] BRANCH revenue is the order total (what the customer paid: after
-- discount, including VAT and delivery). The two are different questions and are labelled so in
-- the admin panel.
--
-- BRANCH ATTRIBUTION. SPEC-08 R4 asks for "the branch the customer chose".
-- Orders carry no customer-chosen branch today; the only branch on an order is
-- `orders.branch_id`, the FULFILLING branch stamped by place_order since 0039.
-- That is what this report attributes to. Orders with no branch (pre-0039
-- history the backfill could not place) are reported on a separate
-- "Unattributed" row rather than silently dropped — SPEC-08 R4: "a documented
-- fallback applies and is visible in the report".
--
-- APPOINTMENT → ORDER CONVERSION. An appointment (not cancelled) scheduled in
-- the range counts as converted when the same customer has a counted order
-- created from the start of the appointment day up to p_conversion_days after
-- it, at ANY branch (online orders are fulfilled wherever the stock is). This
-- is attribution by proximity, not a recorded link — no such link exists.
--
-- Both functions are STABLE and SECURITY INVOKER: they are only executable by
-- service_role (which already bypasses RLS), so there is nothing to elevate.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── R3: per-product sales, returns and stock ─────────────────────────────────
create or replace function public.report_product_sales(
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
  last_sold_at timestamptz
)
language sql
stable
set search_path = public
as $$
  with lines as (
    select
      oi.product_id,
      oi.quantity,
      oi.unit_price_kes,
      o.id as order_id,
      o.status,
      o.payment_status,
      (o.payment_status = 'paid'
        and o.status in ('processing', 'dispatched', 'delivered')) as counted
    from order_items oi
    join orders o on o.id = oi.order_id
    where o.created_at >= p_from
      and o.created_at < p_to
      and (p_branch_id is null or o.branch_id = p_branch_id)
  ),
  agg as (
    select
      l.product_id,
      coalesce(sum(l.quantity) filter (where l.counted), 0)::bigint as units_sold,
      coalesce(sum(l.quantity * l.unit_price_kes) filter (where l.counted), 0)::numeric as revenue_kes,
      count(distinct l.order_id) filter (where l.counted)::bigint as order_count,
      -- A refunded order is reported as refunded, not also as cancelled.
      coalesce(sum(l.quantity) filter (
        where l.status = 'cancelled' and l.payment_status <> 'refunded'
      ), 0)::bigint as cancelled_units,
      coalesce(sum(l.quantity) filter (where l.payment_status = 'refunded'), 0)::bigint
        as refunded_units
    from lines l
    group by l.product_id
  ),
  stock as (
    select i.product_id, coalesce(sum(i.stock), 0)::bigint as current_stock
    from inventory i
    where p_branch_id is null or i.branch_id = p_branch_id
    group by i.product_id
  ),
  -- Most recent counted sale up to the end of the range (any start date), so
  -- "never sold" means never, not "not in this window".
  last_sale as (
    select oi.product_id, max(o.created_at) as last_sold_at
    from order_items oi
    join orders o on o.id = oi.order_id
    where o.created_at < p_to
      and o.payment_status = 'paid'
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
    coalesce(a.revenue_kes, 0),
    coalesce(a.order_count, 0),
    coalesce(a.cancelled_units, 0),
    coalesce(a.refunded_units, 0),
    coalesce(s.current_stock, 0),
    ls.last_sold_at
  from products p
  left join categories c on c.id = p.category_id
  left join agg a on a.product_id = p.id
  left join stock s on s.product_id = p.id
  left join last_sale ls on ls.product_id = p.id
  -- Inactive products only appear when they had activity in the range.
  where p.is_active or a.product_id is not null
  order by p.name;
$$;

revoke all on function public.report_product_sales(timestamptz, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.report_product_sales(timestamptz, timestamptz, uuid)
  to service_role;

-- ── R4: per-branch revenue, orders, payment split, conversion ────────────────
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
    select o.id, o.branch_id, o.total_kes, o.payment_method
    from orders o
    where o.created_at >= p_from
      and o.created_at < p_to
      and o.payment_status = 'paid'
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
      coalesce(sum(c.total_kes), 0)::numeric as revenue_kes,
      count(*)::bigint as order_count,
      coalesce(sum(u.q), 0)::bigint as units,
      coalesce(sum(c.total_kes) filter (where c.payment_method = 'cod'), 0)::numeric as cod_revenue_kes,
      count(*) filter (where c.payment_method = 'cod')::bigint as cod_orders,
      coalesce(sum(c.total_kes) filter (where c.payment_method is distinct from 'cod'), 0)::numeric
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
          and o.payment_status = 'paid'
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

-- ── Permission ───────────────────────────────────────────────────────────────
insert into public.permissions (id, description) values
  ('reports.read', 'View product-analysis and branch-revenue reports and export them as CSV.')
on conflict (id) do nothing;

-- Super Admin and Accountant see every branch. Branch Manager gets the same
-- reports, but the API pins them to their own branch (JWT branch_id), exactly
-- like the other branch-scoped surfaces. Inventory Manager gets them because
-- sell-through and days-of-cover are reorder questions.
insert into public.role_permissions (role_id, permission_id) values
  ('super_admin',       'reports.read'),
  ('accountant',        'reports.read'),
  ('branch_manager',    'reports.read'),
  ('inventory_manager', 'reports.read')
on conflict do nothing;
