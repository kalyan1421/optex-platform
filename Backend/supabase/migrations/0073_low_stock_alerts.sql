-- 0073_low_stock_alerts.sql
--
-- Wave 3 (admin-ops): reorder points and low-stock alerts.
--
-- Stock is per (product, branch) in `inventory` (0001), so the reorder point
-- is too, with a fallback chain resolved in ONE place (the view below):
--
--   inventory.reorder_point   per-branch override         (null = inherit)
--   products.reorder_point    product default             (null = inherit)
--   app_settings 'inventory.default_reorder_point'        (seeded 4, the
--                              threshold the admin grid hard-coded until now)
--
-- A row is LOW when stock <= its effective reorder point. Inactive products
-- and branches are excluded; nobody reorders a retired frame.
--
-- The view exists because PostgREST cannot compare two columns in a filter;
-- `is_low` lets the API page and count low rows server-side.
--
-- The API mirrors the same rule in `modules/admin-ops/stock-threshold.ts`
-- (unit-tested) for the daily alert email.

alter table public.products
  add column if not exists reorder_point int check (reorder_point is null or reorder_point >= 0);
alter table public.inventory
  add column if not exists reorder_point int check (reorder_point is null or reorder_point >= 0);

comment on column public.products.reorder_point is
  'Default low-stock threshold for this product at every branch. Null = use app_settings inventory.default_reorder_point.';
comment on column public.inventory.reorder_point is
  'Per-branch low-stock threshold override. Null = use products.reorder_point, then the global default.';

insert into public.app_settings (key, value, description) values
  ('inventory.default_reorder_point', '4'::jsonb,
   'Low-stock threshold used when neither the branch stock row nor the product sets one.'),
  ('inventory.low_stock_daily_alert', 'false'::jsonb,
   'When true, a daily email lists low-stock rows to inventory managers (all branches) and branch managers (own branch).')
on conflict (key) do nothing;

create or replace view public.inventory_low_stock
with (security_invoker = true) as
with defaults as (
  select coalesce(
    (select case when jsonb_typeof(value) = 'number' then (value #>> '{}')::int end
       from public.app_settings where key = 'inventory.default_reorder_point'),
    4
  ) as default_point
)
select
  i.product_id,
  i.branch_id,
  i.stock,
  p.name  as product_name,
  p.sku,
  b.name  as branch_name,
  coalesce(i.reorder_point, p.reorder_point, d.default_point) as reorder_point,
  case
    when i.reorder_point is not null then 'branch'
    when p.reorder_point is not null then 'product'
    else 'default'
  end as reorder_point_source,
  i.stock <= coalesce(i.reorder_point, p.reorder_point, d.default_point) as is_low,
  greatest(coalesce(i.reorder_point, p.reorder_point, d.default_point) - i.stock, 0) as shortfall,
  i.updated_at
from public.inventory i
join public.products p on p.id = i.product_id
join public.branches b on b.id = i.branch_id
cross join defaults d
where p.is_active and b.is_active;

comment on view public.inventory_low_stock is
  'Every active (product, branch) stock row with its effective reorder point and is_low flag. Service-role only. Wave 3 admin-ops.';

revoke all on public.inventory_low_stock from anon, authenticated;
grant select on public.inventory_low_stock to service_role;

insert into public.permissions (id, description) values
  ('inventory.reorder', 'Set reorder points (low-stock thresholds) per product and per branch.')
on conflict (id) do nothing;

insert into public.role_permissions (role_id, permission_id) values
  ('super_admin',       'inventory.reorder'),
  ('inventory_manager', 'inventory.reorder'),
  ('branch_manager',    'inventory.reorder')
on conflict do nothing;
