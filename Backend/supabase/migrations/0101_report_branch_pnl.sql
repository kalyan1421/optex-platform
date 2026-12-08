-- ─────────────────────────────────────────────────────────────────────────────
-- 0101 — Branch P&L sales aggregate (SPEC-12 C).
--
-- report_branch_pnl_sales(p_from, p_to, p_by_month) returns, per fulfilling
-- branch (and per Nairobi calendar month when p_by_month), the sales side of
-- the P&L. Costs (branch_costs, 0100) are applied in the API.
--
-- Same sale and refund rules as 0092 (report_branch_revenue /
-- report_product_sales), so the P&L agrees with the other reports:
--   * a sale is status IN ('processing','dispatched','delivered') AND
--     payment_status IN ('paid','partially_refunded');
--   * refunds are booked against the order they reverse, in the period the
--     ORDER was placed; a partial refund scales the order by
--     net factor = 1 − refunded_kes ÷ total_kes.
--
-- Columns:
--   * revenue_incl_vat_kes = Σ (total_kes − refunded_kes) — matches Branch
--     Ranking's revenue.
--   * revenue_kes = Σ (total_kes − vat_kes) × net factor — the P&L revenue:
--     after discounts, EXCLUDING VAT (VAT is owed to KRA, not income), with
--     the delivery fee included, net of refunds.
--   * cogs_kes / costed_units — 0092's cost of goods sold: the GRN unit cost
--     of each serial the order consumed (stock_ledger 'sold' rows). Units with
--     no known cost are never given one; units_sold lets the API show
--     coverage. A partial refund does not reduce COGS (goods not returned).
--
-- p_from null = from the beginning (cumulative figures for ROI). Months are
-- bucketed in Africa/Nairobi (0095). Orders with no fulfilling branch come
-- back with branch_id null. STABLE, SECURITY INVOKER, service_role only, like
-- 0062/0092. Idempotent (create or replace).
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.report_branch_pnl_sales(
  p_from timestamptz,
  p_to timestamptz,
  p_by_month boolean default false
)
returns table (
  branch_id uuid,
  month date,
  order_count bigint,
  units_sold bigint,
  revenue_incl_vat_kes numeric,
  revenue_kes numeric,
  costed_units bigint,
  cogs_kes numeric
)
language sql
stable
set search_path = public
as $$
  with counted as (
    select
      o.id,
      o.branch_id,
      case when p_by_month
        then date_trunc('month', o.created_at at time zone 'Africa/Nairobi')::date
      end as month,
      (o.total_kes - o.refunded_kes) as incl_vat_kes,
      (o.total_kes - o.vat_kes) * case
        when o.payment_status::text = 'partially_refunded' and o.total_kes > 0
          then greatest(0, 1 - o.refunded_kes / o.total_kes)
        else 1
      end as net_kes
    from orders o
    where (p_from is null or o.created_at >= p_from)
      and o.created_at < p_to
      and o.payment_status::text in ('paid', 'partially_refunded')
      and o.status in ('processing', 'dispatched', 'delivered')
  ),
  lines as (
    select oi.id as order_item_id, oi.order_id, oi.quantity
    from order_items oi
    join counted c on c.id = oi.order_id
  ),
  line_cost as (
    select
      sl.reference_id as order_item_id,
      count(*) filter (where ps.cost_price_kes is not null)::bigint as costed_units,
      coalesce(sum(ps.cost_price_kes), 0)::numeric as cogs_kes
    from stock_ledger sl
    join product_serials ps on ps.id = sl.serial_id
    where sl.movement_type = 'sold'
      and sl.reference_type = 'order_item'
      and sl.reference_id in (select l.order_item_id from lines l)
    group by sl.reference_id
  ),
  per_order as (
    select
      l.order_id,
      sum(l.quantity)::bigint as units,
      coalesce(sum(least(coalesce(lc.costed_units, 0), l.quantity)), 0)::bigint as costed_units,
      coalesce(sum(lc.cogs_kes), 0)::numeric as cogs_kes
    from lines l
    left join line_cost lc on lc.order_item_id = l.order_item_id
    group by l.order_id
  )
  select
    c.branch_id,
    c.month,
    count(*)::bigint,
    coalesce(sum(po.units), 0)::bigint,
    round(coalesce(sum(c.incl_vat_kes), 0), 2),
    round(coalesce(sum(c.net_kes), 0), 2),
    coalesce(sum(po.costed_units), 0)::bigint,
    round(coalesce(sum(po.cogs_kes), 0), 2)
  from counted c
  left join per_order po on po.order_id = c.id
  group by c.branch_id, c.month
  order by c.month nulls first, c.branch_id;
$$;

revoke all on function public.report_branch_pnl_sales(timestamptz, timestamptz, boolean)
  from public, anon, authenticated;
grant execute on function public.report_branch_pnl_sales(timestamptz, timestamptz, boolean)
  to service_role;
