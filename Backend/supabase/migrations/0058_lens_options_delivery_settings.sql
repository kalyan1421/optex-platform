-- 0058 · Lens configurator options + admin-configurable delivery settings.
--
-- WHAT
--   1. `lens_options` — the catalogue of lens choices a customer picks when
--      buying a frame: one VISION type (frame only / single vision / bifocal /
--      progressive / reading) plus any number of COATINGS (anti-glare,
--      blue-light filter, photochromic, scratch-resistant). Prices in whole KES.
--   2. `delivery_settings` — a single-row table holding the flat delivery fee,
--      the free-delivery threshold, and whether store pickup / Nairobi same-day
--      are offered. Before this the fee was a literal 300 inside place_order.
--   3. `order_items.lens_selection` + `order_items.lens_price_kes` — the priced
--      snapshot of what the customer chose, frozen at checkout so later price
--      edits never rewrite an order.
--   4. Permission `settings.write` (Super Admin) for the admin editor.
--
-- WHAT IS DELIBERATELY REUSED, NOT DUPLICATED
--   * `orders.shipping_kes` (0001) already IS the delivery fee — the API
--     exposes it as `shippingKes` and every client already renders it. No
--     `delivery_fee_kes` column is added; the delivery fee lands there.
--   * `cart_items.lens_option` (0001) already carries a per-line configuration
--     and is part of the line's uniqueness key. The API stores the customer's
--     lens choice in it under the reserved key `lens`
--     (`{"lens":{"visionId","coatingIds","prescriptionId","prescriptionLater"}}`),
--     ids only — prices are always looked up here, never taken from a client.
--   * `prescriptions.order_id` (0001) is how an order is linked to the
--     prescription the customer selected; place_order (0059) stamps it.
--
-- SEED PRICES ARE PLACEHOLDERS. Every price below is a sensible Nairobi
-- default chosen by the dev team, NOT a figure confirmed by Optex. The owner
-- edits them in Admin → Settings → Lenses & delivery; nothing in code depends
-- on the amounts.
--
-- RLS: public (anon + authenticated) may read ACTIVE options and the delivery
-- settings — the storefront needs both before sign-in. No write policies: the
-- admin panel writes through the API's service-role client.
-- ─────────────────────────────────────────────────────────────────────────────

-- ─── 1. lens_options ─────────────────────────────────────────────────────────

create table if not exists lens_options (
  id                    uuid primary key default gen_random_uuid(),
  -- Stable machine key. `frame_only` is special-cased (coatings need a lens);
  -- every other code is informational.
  code                  text not null unique check (code ~ '^[a-z0-9_]{2,40}$'),
  kind                  text not null check (kind in ('vision', 'coating')),
  name                  text not null check (length(btrim(name)) between 1 and 80),
  description           text check (description is null or length(description) <= 500),
  price_kes             integer not null default 0 check (price_kes >= 0 and price_kes <= 1000000),
  requires_prescription boolean not null default false,
  sort                  integer not null default 0,
  active                boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists lens_options_kind_sort_idx on lens_options (kind, sort, name);

comment on table lens_options is
  'Lens configurator choices. kind=vision: pick exactly one; kind=coating: pick any. price_kes is per pair of lenses, whole KES. Seed prices are owner-editable defaults.';

alter table lens_options enable row level security;

drop policy if exists "public reads active lens options" on lens_options;
create policy "public reads active lens options"
  on lens_options for select
  to anon, authenticated
  using (active);

-- Defaults — OWNER TO CONFIRM every price. `on conflict (code) do nothing` so a
-- re-run never overwrites a price the owner has since edited.
insert into lens_options (code, kind, name, description, price_kes, requires_prescription, sort) values
  ('frame_only',    'vision',  'Frame only',
     'Just the frame with demo lenses — fit your own lenses later.', 0, false, 10),
  ('single_vision', 'vision',  'Single vision',
     'One prescription across the whole lens, for distance or near.', 2500, true, 20),
  ('reading',       'vision',  'Reading',
     'Magnifying lenses for close-up work at a single reading strength.', 1500, true, 30),
  ('bifocal',       'vision',  'Bifocal',
     'Two zones — distance on top, reading below — with a visible line.', 4500, true, 40),
  ('progressive',   'vision',  'Progressive',
     'Seamless distance, intermediate and reading zones with no visible line.', 8500, true, 50),
  ('anti_glare',    'coating', 'Anti-glare',
     'Cuts reflections from screens, headlights and overhead lights.', 1000, false, 10),
  ('blue_light',    'coating', 'Blue-light filter',
     'Filters part of the blue light from phones and computer screens.', 1500, false, 20),
  ('scratch_resistant', 'coating', 'Scratch-resistant',
     'A hard coat that helps lenses resist everyday scratches.', 800, false, 30),
  ('photochromic',  'coating', 'Photochromic',
     'Lenses that darken in sunlight and clear indoors.', 3000, false, 40)
on conflict (code) do nothing;

-- ─── 2. delivery_settings (singleton) ───────────────────────────────────────

create table if not exists delivery_settings (
  -- Singleton: the primary key can only ever be `true`.
  id                boolean primary key default true check (id),
  flat_fee_kes      integer not null default 300 check (flat_fee_kes >= 0 and flat_fee_kes <= 100000),
  -- Orders whose subtotal (frames + lenses, before promo discount and VAT)
  -- reaches this amount ship free. NULL = no free-delivery threshold.
  free_over_kes     integer default 5000 check (free_over_kes is null or free_over_kes >= 0),
  -- Informational: the storefront advertises Nairobi same-day delivery. It
  -- does not change the fee.
  nairobi_same_day  boolean not null default false,
  -- When false, checkout refuses `deliveryOption: 'pickup'`.
  pickup_in_store   boolean not null default true,
  updated_at        timestamptz not null default now()
);

comment on table delivery_settings is
  'Single row. flat_fee_kes applies to home delivery unless the order subtotal >= free_over_kes; store pickup is always free. Defaults are owner-editable.';

insert into delivery_settings (id) values (true) on conflict (id) do nothing;

alter table delivery_settings enable row level security;

drop policy if exists "public reads delivery settings" on delivery_settings;
create policy "public reads delivery settings"
  on delivery_settings for select
  to anon, authenticated
  using (true);

-- ─── 3. order_items snapshot columns ────────────────────────────────────────

alter table order_items
  add column if not exists lens_selection jsonb,
  add column if not exists lens_price_kes numeric(10,2) not null default 0;

comment on column order_items.lens_selection is
  'Priced lens snapshot frozen at checkout: {vision:{id,code,name,price_kes}, coatings:[{id,code,name,price_kes}], requires_prescription, prescription_id, prescription_later, lens_price_kes}. NULL = no lens chosen (frame as sold).';
comment on column order_items.lens_price_kes is
  'Per-unit lens price (vision + coatings) included in unit_price_kes. Frame price = unit_price_kes - lens_price_kes.';

-- ─── 4. Permission ──────────────────────────────────────────────────────────

insert into public.permissions (id, description) values
  ('settings.write', 'Edit store settings: lens options and prices, delivery fee and thresholds.')
on conflict (id) do nothing;

insert into public.role_permissions (role_id, permission_id) values
  ('super_admin', 'settings.write')
on conflict do nothing;
