-- 0106 · SPEC-12 F: delivery zones and pickup stations.
--
-- WHAT
--   1. `delivery_zones` — a named group of counties with its own home-delivery
--      fee, an optional free-delivery threshold, and optional same-day delivery
--      (extra fee, Nairobi-time cutoff).
--   2. `pickup_stations` — courier pickup points (Wells Fargo by default),
--      each in one zone; a station order pays its zone's fee.
--   3. `orders.delivery_zone_id`, `orders.pickup_station_id`,
--      `orders.same_day_delivery` — the choice `place_order` (0107) stores.
--
-- DEFAULTS
--   Nothing is seeded. With no ACTIVE zone the fee is exactly today's flat fee
--   from `delivery_settings` (0058): KES 300, free from KES 5,000. A county no
--   active zone lists also gets the flat fee. See `delivery_quote()` in 0107.
--
-- RLS: enabled with zero policies (service-role only, the 0025 pattern). The
-- storefront and the app read active zones and stations through
-- `GET /api/delivery/options`.
--
-- PERMISSION: reuses `settings.write` (0058, super_admin), which already
-- guards the delivery fee editor. Admin page: /settings/delivery.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.delivery_zones (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null check (length(btrim(name)) between 1 and 120),
  -- County names as the customer types them in the address form. Matching is
  -- case-insensitive and ignores a trailing " county" (delivery_county_key()).
  counties            text[] not null default '{}',
  fee_kes             integer not null check (fee_kes >= 0 and fee_kes <= 100000),
  -- Orders whose subtotal reaches this amount get the base fee waived.
  -- NULL = no free delivery in this zone.
  free_from_kes       integer check (free_from_kes is null or free_from_kes >= 0),
  same_day_available  boolean not null default false,
  -- Added on top of the base fee (even when the base fee is waived).
  same_day_fee_kes    integer check (same_day_fee_kes is null or (same_day_fee_kes >= 0 and same_day_fee_kes <= 100000)),
  -- Same-day is offered only while Nairobi local time is before this.
  -- NULL = no cutoff.
  same_day_cutoff     time,
  active              boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

comment on table public.delivery_zones is
  'SPEC-12 F. Home-delivery pricing per group of counties. No active zone = the flat delivery_settings fee applies everywhere.';

create table if not exists public.pickup_stations (
  id          uuid primary key default gen_random_uuid(),
  -- RESTRICT: a zone with stations cannot be deleted; deactivate it instead.
  zone_id     uuid not null references public.delivery_zones(id) on delete restrict,
  name        text not null check (length(btrim(name)) between 1 and 160),
  address     text not null check (length(btrim(address)) between 1 and 300),
  provider    text not null default 'Wells Fargo' check (length(btrim(provider)) between 1 and 80),
  lat         double precision check (lat is null or lat between -90 and 90),
  lng         double precision check (lng is null or lng between -180 and 180),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists pickup_stations_zone_idx on public.pickup_stations (zone_id);

comment on table public.pickup_stations is
  'SPEC-12 F. Courier pickup points, entered by hand (no courier API). A station order pays its zone''s fee.';

alter table public.delivery_zones  enable row level security;
alter table public.pickup_stations enable row level security;

-- Orders keep their delivery choice. RESTRICT so a used zone or station can
-- only be deactivated, never deleted from under an order (the API answers 409).
alter table public.orders
  add column if not exists delivery_zone_id  uuid references public.delivery_zones(id) on delete restrict,
  add column if not exists pickup_station_id uuid references public.pickup_stations(id) on delete restrict,
  add column if not exists same_day_delivery boolean not null default false;

create index if not exists orders_delivery_zone_idx  on public.orders (delivery_zone_id)  where delivery_zone_id is not null;
create index if not exists orders_pickup_station_idx on public.orders (pickup_station_id) where pickup_station_id is not null;

comment on column public.orders.delivery_zone_id is
  'SPEC-12 F: zone whose fee priced this order (home delivery or station). NULL = flat fee or branch pickup.';
comment on column public.orders.pickup_station_id is
  'SPEC-12 F: courier pickup station chosen at checkout, when any.';
comment on column public.orders.same_day_delivery is
  'SPEC-12 F: customer chose same-day delivery (zone fee + same-day fee).';

-- The matching key for a county name: lower case, single spaces, no trailing
-- " county". Mirrored by `countyKey()` in the API and the clients.
create or replace function public.delivery_county_key(p text)
returns text
language sql
immutable
as $$
  select nullif(
    regexp_replace(regexp_replace(lower(btrim(coalesce(p, ''))), '\s+', ' ', 'g'), ' county$', ''),
    ''
  );
$$;

revoke all on function public.delivery_county_key(text) from public, anon, authenticated;
grant execute on function public.delivery_county_key(text) to service_role;
