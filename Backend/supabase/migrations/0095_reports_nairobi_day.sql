-- ─────────────────────────────────────────────────────────────────────────────
-- 0095 — Reports: the appointment conversion window starts at the start of the
-- appointment's day in Africa/Nairobi, not in the session time zone.
--
-- 0092's report_branch_revenue counted an appointment as converted when the
-- customer placed a counted order from `date_trunc('day', a.scheduled_at)`.
-- On a timestamptz, date_trunc truncates in the SESSION time zone — UTC on
-- Supabase — so the window opened at 03:00 Nairobi time. An order placed
-- between midnight and 03:00 Nairobi on the day of a morning appointment was
-- not counted as a conversion, and the result depended on the connection's
-- TimeZone setting.
--
-- Now: (date_trunc('day', scheduled_at at time zone 'Africa/Nairobi')
--       at time zone 'Africa/Nairobi') — midnight Nairobi as a timestamptz.
--
-- Every other bound in the report functions is already timezone-safe: the
-- order and appointment ranges compare timestamptz values against p_from /
-- p_to, which the API computes as Nairobi half-open ranges
-- (reports.service.ts), and the window's end is scheduled_at + N days (an
-- instant, no bucketing). report_product_sales has no date bucketing, so it
-- is not redefined.
--
-- Same signature and return type as 0092 (CREATE OR REPLACE); the body is
-- 0092's with only that line changed. Safe to apply before or after the API.
-- ─────────────────────────────────────────────────────────────────────────────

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
          -- From the start of the appointment's NAIROBI calendar day (see header).
          and o.created_at >= (date_trunc('day', a.scheduled_at at time zone 'Africa/Nairobi')
                               at time zone 'Africa/Nairobi')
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
