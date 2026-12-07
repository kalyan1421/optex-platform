-- 0055 · Owner-photographed frames replace the lens2cart reference catalogue.
--
-- SOURCE. On 2026-12-07 the owner supplied studio photos of 24 eyeglass frames
-- actually held in stock (a front view and an angled view of each). The images
-- were trimmed, flattened onto pure white and centred on a 1200x1200 canvas,
-- and ship with the storefront at apps/web/public/products/<slug>/front.webp
-- and angle.webp. products.images therefore holds RELATIVE paths starting with
-- "/" (sprint contract C10): the storefront serves them from its own origin;
-- admin and mobile prefix the storefront base URL.
--
-- PRODUCT DATA follows 0030's conventions exactly (name = rim + shape + style +
-- "Eyeglasses — <Colour>", slug = the name, short factual description). Brand
-- and model are what is printed on each frame's demo-lens sticker; the model
-- goes in parentheses in the name (0030's "(Magneto Premium)" precedent) so
-- same-coloured frames stay distinguishable. Frames with no readable brand are
-- brand 'Optex' and sku OPX-F<photo number>; branded frames whose model number
-- is not visible also use OPX-F<nn>. Size markings (eye□bridge-temple) are
-- quoted only where legible on the frame. Frame material is a visual
-- judgement from the photos, except 'Titanium' on T-6021, which is printed.
-- Price is the standard catalogue price, KES 3,500, for every frame including
-- the kids frame (owner's instruction, 2026-12-07).
--
-- IDEMPOTENT. Upsert on sku (same shape as 0030); the opening-stock block only
-- inserts serials whose deterministic serial numbers do not exist yet, so a
-- re-run adds nothing.

-- Same reference rows 0030 seeds, for the same reason: on a fresh database
-- seed.sql (which creates categories) runs only after every migration.
insert into categories (slug, name, sort_order) values
  ('eyeglasses',      'Eyeglasses',      1),
  ('sunglasses',      'Sunglasses',      2),
  ('kids',            'Kids',            3),
  ('computer-glasses','Computer Glasses',4),
  ('reading-glasses', 'Reading Glasses', 5)
on conflict (slug) do nothing;

-- ─── 1. The 24 frames ────────────────────────────────────────────────────────
-- 0020's products_seed_inventory trigger gives each new row a zero-stock
-- inventory row at every active branch.

with c as (select id, slug from categories)
insert into products (sku, slug, name, category_id, brand, frame_material, frame_shape, gender, description, price_kes, images, is_active)
values
  -- photo 1
  ('OPX-F01', 'full-rim-cat-eye-classic-eyeglasses-blue-clear-gradient', 'Full Rim Cat Eye Classic Eyeglasses — Blue/Clear Gradient',
     (select id from c where slug = 'eyeglasses'),
     'Optex', 'Acetate', 'Cat-Eye', 'women',
     'Cat-Eye frame in acetate, blue/clear gradient.',
     3500.00, array['/products/full-rim-cat-eye-classic-eyeglasses-blue-clear-gradient/front.webp', '/products/full-rim-cat-eye-classic-eyeglasses-blue-clear-gradient/angle.webp'], true),
  -- photo 2
  ('CYANIDE-2775', 'full-rim-rectangle-classic-eyeglasses-cyanide-2775-blue', 'Full Rim Rectangle Classic Eyeglasses (Cyanide 2775) — Blue',
     (select id from c where slug = 'eyeglasses'),
     'Cyanide', 'Acetate', 'Rectangle', 'unisex',
     'Rectangle frame in acetate, blue. Cyanide Eyewear 2775.',
     3500.00, array['/products/full-rim-rectangle-classic-eyeglasses-cyanide-2775-blue/front.webp', '/products/full-rim-rectangle-classic-eyeglasses-cyanide-2775-blue/angle.webp'], true),
  -- photo 3
  ('OPX-F03', 'full-rim-cat-eye-classic-eyeglasses-black-green', 'Full Rim Cat Eye Classic Eyeglasses — Black/Green',
     (select id from c where slug = 'eyeglasses'),
     'Optex', 'Acetate', 'Cat-Eye', 'women',
     'Cat-Eye frame in acetate, black/green. Green temples.',
     3500.00, array['/products/full-rim-cat-eye-classic-eyeglasses-black-green/front.webp', '/products/full-rim-cat-eye-classic-eyeglasses-black-green/angle.webp'], true),
  -- photo 4
  ('GREYVORIN-GJ3088', 'full-rim-rectangle-classic-eyeglasses-greyvorin-gj3088-black-silver', 'Full Rim Rectangle Classic Eyeglasses (Greyvorin GJ3088) — Black/Silver',
     (select id from c where slug = 'eyeglasses'),
     'Greyvorin', 'Acetate', 'Rectangle', 'unisex',
     'Rectangle frame in acetate, black/silver. Greyvorin Eyewear GJ3088, silver metal temples. Size 52□17-140.',
     3500.00, array['/products/full-rim-rectangle-classic-eyeglasses-greyvorin-gj3088-black-silver/front.webp', '/products/full-rim-rectangle-classic-eyeglasses-greyvorin-gj3088-black-silver/angle.webp'], true),
  -- photo 5
  ('OPX-F05', 'full-rim-rectangle-classic-eyeglasses-horizon-blue', 'Full Rim Rectangle Classic Eyeglasses (Horizon) — Blue',
     (select id from c where slug = 'eyeglasses'),
     'Horizon', 'Acetate', 'Rectangle', 'unisex',
     'Rectangle frame in acetate, blue.',
     3500.00, array['/products/full-rim-rectangle-classic-eyeglasses-horizon-blue/front.webp', '/products/full-rim-rectangle-classic-eyeglasses-horizon-blue/angle.webp'], true),
  -- photo 6
  ('OPX-F06', 'full-rim-square-classic-eyeglasses-100108-blue', 'Full Rim Square Classic Eyeglasses (100108) — Blue',
     (select id from c where slug = 'eyeglasses'),
     'Optex', 'Acetate', 'Square', 'unisex',
     'Square frame in acetate, blue. Size 52□19-147.',
     3500.00, array['/products/full-rim-square-classic-eyeglasses-100108-blue/front.webp', '/products/full-rim-square-classic-eyeglasses-100108-blue/angle.webp'], true),
  -- photo 7
  ('OPX-F07', 'full-rim-round-classic-eyeglasses-black-red', 'Full Rim Round Classic Eyeglasses — Black/Red',
     (select id from c where slug = 'eyeglasses'),
     'Optex', 'Acetate', 'Round', 'unisex',
     'Round frame in acetate, black/red. Red temples.',
     3500.00, array['/products/full-rim-round-classic-eyeglasses-black-red/front.webp', '/products/full-rim-round-classic-eyeglasses-black-red/angle.webp'], true),
  -- photo 8
  ('MUELLERS-BA22802', 'full-rim-round-classic-eyeglasses-muellers-ba22802-black', 'Full Rim Round Classic Eyeglasses (Muellers BA22802) — Black',
     (select id from c where slug = 'eyeglasses'),
     'Muellers', 'Acetate', 'Round', 'unisex',
     'Round frame in acetate, black. Muellers Eyewear BA22802. Size 51□18-141.',
     3500.00, array['/products/full-rim-round-classic-eyeglasses-muellers-ba22802-black/front.webp', '/products/full-rim-round-classic-eyeglasses-muellers-ba22802-black/angle.webp'], true),
  -- photo 9
  ('OPX-F09', 'full-rim-wayfarer-classic-eyeglasses-black', 'Full Rim Wayfarer Classic Eyeglasses — Black',
     (select id from c where slug = 'eyeglasses'),
     'Optex', 'Acetate', 'Wayfarer', 'unisex',
     'Wayfarer frame in acetate, black.',
     3500.00, array['/products/full-rim-wayfarer-classic-eyeglasses-black/front.webp', '/products/full-rim-wayfarer-classic-eyeglasses-black/angle.webp'], true),
  -- photo 10
  ('OPX-F10', 'full-rim-wayfarer-classic-eyeglasses-black-blue', 'Full Rim Wayfarer Classic Eyeglasses — Black/Blue',
     (select id from c where slug = 'eyeglasses'),
     'Optex', 'Acetate', 'Wayfarer', 'unisex',
     'Wayfarer frame in acetate, black/blue. Blue temples.',
     3500.00, array['/products/full-rim-wayfarer-classic-eyeglasses-black-blue/front.webp', '/products/full-rim-wayfarer-classic-eyeglasses-black-blue/angle.webp'], true),
  -- photo 11
  ('X-STREET-51006', 'full-rim-rectangle-classic-eyeglasses-x-street-51006-burgundy', 'Full Rim Rectangle Classic Eyeglasses (X-Street 51006) — Burgundy',
     (select id from c where slug = 'eyeglasses'),
     'X-Street Vision', 'Acetate', 'Rectangle', 'unisex',
     'Rectangle frame in acetate, burgundy. X-Street Vision 51006. Size 49□16-138.',
     3500.00, array['/products/full-rim-rectangle-classic-eyeglasses-x-street-51006-burgundy/front.webp', '/products/full-rim-rectangle-classic-eyeglasses-x-street-51006-burgundy/angle.webp'], true),
  -- photo 12
  ('OPX-F12', 'full-rim-square-classic-eyeglasses-brown-clear-gradient', 'Full Rim Square Classic Eyeglasses — Brown/Clear Gradient',
     (select id from c where slug = 'eyeglasses'),
     'Optex', 'Acetate', 'Square', 'unisex',
     'Square frame in acetate, brown/clear gradient.',
     3500.00, array['/products/full-rim-square-classic-eyeglasses-brown-clear-gradient/front.webp', '/products/full-rim-square-classic-eyeglasses-brown-clear-gradient/angle.webp'], true),
  -- photo 13
  ('TITAN-DH3195', 'full-rim-rectangle-classic-eyeglasses-titan-eye-plus-dh3195-gunmetal', 'Full Rim Rectangle Classic Eyeglasses (Titan Eye+ DH3195) — Gunmetal',
     (select id from c where slug = 'eyeglasses'),
     'Titan Eye+', 'Metal', 'Rectangle', 'unisex',
     'Rectangle frame in metal, gunmetal. Titan Eye+ DH 3195, adjustable nose pads. Size 52□18.',
     3500.00, array['/products/full-rim-rectangle-classic-eyeglasses-titan-eye-plus-dh3195-gunmetal/front.webp', '/products/full-rim-rectangle-classic-eyeglasses-titan-eye-plus-dh3195-gunmetal/angle.webp'], true),
  -- photo 14
  ('DAVID-JACOBS-T-6021', 'full-rim-square-classic-eyeglasses-david-jacobs-t-6021-navy-teal', 'Full Rim Square Classic Eyeglasses (David Jacob''s T-6021) — Navy/Teal',
     (select id from c where slug = 'eyeglasses'),
     'David Jacob''s', 'Titanium', 'Square', 'unisex',
     'Square frame in titanium, navy/teal. David Jacob''s T-6021, patterned teal temples, adjustable nose pads. Size 53□17-135.',
     3500.00, array['/products/full-rim-square-classic-eyeglasses-david-jacobs-t-6021-navy-teal/front.webp', '/products/full-rim-square-classic-eyeglasses-david-jacobs-t-6021-navy-teal/angle.webp'], true),
  -- photo 15
  ('OPX-F15', 'full-rim-browline-classic-eyeglasses-rhythm-blu-block-green-silver', 'Full Rim Browline Classic Eyeglasses (Rhythm Blu Block) — Green/Silver',
     (select id from c where slug = 'computer-glasses'),
     'Rhythm', 'Acetate/Metal', 'Browline', 'unisex',
     'Browline frame in acetate/metal, green/silver. Rhythm Blu Block, adjustable nose pads.',
     3500.00, array['/products/full-rim-browline-classic-eyeglasses-rhythm-blu-block-green-silver/front.webp', '/products/full-rim-browline-classic-eyeglasses-rhythm-blu-block-green-silver/angle.webp'], true),
  -- photo 16
  ('OPX-F16', 'full-rim-geometric-classic-eyeglasses-havana-gold', 'Full Rim Geometric Classic Eyeglasses — Havana/Gold',
     (select id from c where slug = 'eyeglasses'),
     'Optex', 'Acetate', 'Geometric', 'unisex',
     'Geometric frame in acetate, havana/gold. Marked 63602, gold metal temples. Size 54□16-145.',
     3500.00, array['/products/full-rim-geometric-classic-eyeglasses-havana-gold/front.webp', '/products/full-rim-geometric-classic-eyeglasses-havana-gold/angle.webp'], true),
  -- photo 17
  ('WILLIAM-MOSCOT-2511105', 'full-rim-rectangle-classic-eyeglasses-william-moscot-2511105-blue', 'Full Rim Rectangle Classic Eyeglasses (William Moscot 2511105) — Blue',
     (select id from c where slug = 'eyeglasses'),
     'William Moscot', 'Acetate', 'Rectangle', 'unisex',
     'Rectangle frame in acetate, blue. William Moscot Eyewear 2511105. Size 55□17-148.',
     3500.00, array['/products/full-rim-rectangle-classic-eyeglasses-william-moscot-2511105-blue/front.webp', '/products/full-rim-rectangle-classic-eyeglasses-william-moscot-2511105-blue/angle.webp'], true),
  -- photo 18
  ('AUDIENCE-904346', 'full-rim-rectangle-classic-eyeglasses-audience-904346-brown', 'Full Rim Rectangle Classic Eyeglasses (Audience 904346) — Brown',
     (select id from c where slug = 'eyeglasses'),
     'Audience', 'Acetate', 'Rectangle', 'unisex',
     'Rectangle frame in acetate, brown. Audience 904346. Size 52□18-145.',
     3500.00, array['/products/full-rim-rectangle-classic-eyeglasses-audience-904346-brown/front.webp', '/products/full-rim-rectangle-classic-eyeglasses-audience-904346-brown/angle.webp'], true),
  -- photo 19
  ('CYANIDE-7937', 'full-rim-square-classic-eyeglasses-cyanide-7937-transparent-blue', 'Full Rim Square Classic Eyeglasses (Cyanide 7937) — Transparent Blue',
     (select id from c where slug = 'eyeglasses'),
     'Cyanide', 'Acetate', 'Square', 'unisex',
     'Square frame in acetate, transparent blue. Cyanide Eyewear 7937. Size 52□18-138.',
     3500.00, array['/products/full-rim-square-classic-eyeglasses-cyanide-7937-transparent-blue/front.webp', '/products/full-rim-square-classic-eyeglasses-cyanide-7937-transparent-blue/angle.webp'], true),
  -- photo 20
  ('INMATER-2707', 'full-rim-browline-classic-eyeglasses-inmater-2707-navy-silver', 'Full Rim Browline Classic Eyeglasses (Inmater 2707) — Navy/Silver',
     (select id from c where slug = 'eyeglasses'),
     'Inmater', 'Acetate/Metal', 'Browline', 'unisex',
     'Browline frame in acetate/metal, navy/silver. Inmater Eyewear 2707, adjustable nose pads. Size 52□20.',
     3500.00, array['/products/full-rim-browline-classic-eyeglasses-inmater-2707-navy-silver/front.webp', '/products/full-rim-browline-classic-eyeglasses-inmater-2707-navy-silver/angle.webp'], true),
  -- photo 21
  ('OPX-F21', 'full-rim-rectangle-classic-eyeglasses-john-miller-navy-silver', 'Full Rim Rectangle Classic Eyeglasses (John Miller) — Navy/Silver',
     (select id from c where slug = 'eyeglasses'),
     'John Miller', 'Acetate', 'Rectangle', 'unisex',
     'Rectangle frame in acetate, navy/silver. John Miller Eyewear, silver metal temples.',
     3500.00, array['/products/full-rim-rectangle-classic-eyeglasses-john-miller-navy-silver/front.webp', '/products/full-rim-rectangle-classic-eyeglasses-john-miller-navy-silver/angle.webp'], true),
  -- photo 22
  ('YUGPME-202431', 'full-rim-round-classic-eyeglasses-yugpme-202431-navy', 'Full Rim Round Classic Eyeglasses (Yugpme 202431) — Navy',
     (select id from c where slug = 'eyeglasses'),
     'Yugpme', 'Acetate', 'Round', 'unisex',
     'Round frame in acetate, navy. Yugpme Eyewear 202431. Size 50□18-140.',
     3500.00, array['/products/full-rim-round-classic-eyeglasses-yugpme-202431-navy/front.webp', '/products/full-rim-round-classic-eyeglasses-yugpme-202431-navy/angle.webp'], true),
  -- photo 23
  ('OPX-F23', 'full-rim-round-classic-eyeglasses-horizon-blue', 'Full Rim Round Classic Eyeglasses (Horizon) — Blue',
     (select id from c where slug = 'eyeglasses'),
     'Horizon', 'Acetate', 'Round', 'unisex',
     'Round frame in acetate, blue.',
     3500.00, array['/products/full-rim-round-classic-eyeglasses-horizon-blue/front.webp', '/products/full-rim-round-classic-eyeglasses-horizon-blue/angle.webp'], true),
  -- photo 24
  ('GIRAFFE-TR1004', 'full-rim-round-kids-eyeglasses-giraffe-tr1004-transparent-blue', 'Full Rim Round Kids Eyeglasses (Giraffe TR1004) — Transparent Blue',
     (select id from c where slug = 'kids'),
     'Giraffe', 'TR90', 'Round', 'kids',
     'Round frame in tr90, transparent blue. Giraffe Eyewear TR1004. Size 51□18-140.',
     3500.00, array['/products/full-rim-round-kids-eyeglasses-giraffe-tr1004-transparent-blue/front.webp', '/products/full-rim-round-kids-eyeglasses-giraffe-tr1004-transparent-blue/angle.webp'], true)

on conflict (sku) do update set
  slug            = excluded.slug,
  name            = excluded.name,
  category_id     = excluded.category_id,
  brand           = excluded.brand,
  frame_material  = excluded.frame_material,
  frame_shape     = excluded.frame_shape,
  gender          = excluded.gender,
  description     = excluded.description,
  price_kes       = excluded.price_kes,
  images          = excluded.images,
  updated_at      = now();

-- ─── 2. Opening stock: 2 units of each frame at one branch ──────────────────
-- Stock is one central pool (client answers), so all units go to a single
-- branch: the first active branch by (created_at, name, id) -- deterministic
-- even when branches were inserted in one statement and share created_at.
--
-- Recorded the way 0026 says stock exists: one product_serials row per frame
-- plus a stock_ledger 'received' row, with the inventory.stock cache bumped
-- to match -- exactly what post_grn() writes per serial, so FIFO checkout
-- (deduct_stock_fifo) can consume them. It deliberately does NOT go through a
-- GRN: goods_received_items.unit_cost_kes is NOT NULL and the purchase cost of
-- these frames is unknown, and 0026's rule is that cost is never fabricated
-- (NULL cost = "not from a GRN", flagged by margin/aging reports). The ledger
-- rows carry reference_type 'opening_stock' so the serial trace shows where
-- the units came from. Further stock arrives through admin Inventory ->
-- Receiving (GRN) as usual.
--
-- Serial numbers are deterministic, <SKU>-0001 and <SKU>-0002, and
-- product_serials.serial_number is UNIQUE: a re-run inserts nothing, and the
-- cache is only bumped by the number of serials actually inserted. Once a unit
-- has sold its serial still exists (status 'sold'), so re-running never
-- restocks it either.
--
-- On a brand-new database there are no branches yet (seed.sql creates them
-- after all migrations); this block then does nothing and seed.sql's generic
-- per-product dev stock covers these products like every other one.

do $$
declare
  v_qty     constant int := 2;
  v_branch  uuid;
  v_product record;
  v_serial  uuid;
  v_added   int;
  v_n       int;
begin
  select id into v_branch
  from   branches
  where  is_active
  order  by created_at, name, id
  limit  1;

  if v_branch is null then
    raise notice '0055: no active branch yet -- opening stock skipped';
    return;
  end if;

  for v_product in
    select id, sku
    from   products
    where  sku in ('OPX-F01', 'CYANIDE-2775', 'OPX-F03', 'GREYVORIN-GJ3088', 'OPX-F05', 'OPX-F06', 'OPX-F07', 'MUELLERS-BA22802', 'OPX-F09', 'OPX-F10', 'X-STREET-51006', 'OPX-F12', 'TITAN-DH3195', 'DAVID-JACOBS-T-6021', 'OPX-F15', 'OPX-F16', 'WILLIAM-MOSCOT-2511105', 'AUDIENCE-904346', 'CYANIDE-7937', 'INMATER-2707', 'OPX-F21', 'YUGPME-202431', 'OPX-F23', 'GIRAFFE-TR1004')
    order  by sku
  loop
    v_added := 0;
    for v_n in 1..v_qty loop
      v_serial := null;
      insert into product_serials (product_id, serial_number, status, current_branch_id, cost_price_kes, received_at)
      values (v_product.id, v_product.sku || '-' || lpad(v_n::text, 4, '0'), 'in_stock', v_branch, null, now())
      on conflict (serial_number) do nothing
      returning id into v_serial;

      if v_serial is not null then
        insert into stock_ledger (serial_id, product_id, movement_type, to_branch_id, reference_type, reference_id)
        values (v_serial, v_product.id, 'received', v_branch, 'opening_stock', null);
        v_added := v_added + 1;
      end if;
    end loop;

    if v_added > 0 then
      insert into inventory (product_id, branch_id, stock)
      values (v_product.id, v_branch, v_added)
      on conflict (product_id, branch_id)
        do update set stock = inventory.stock + excluded.stock, updated_at = now();
    end if;
  end loop;
end
$$;

-- ─── 3. Retire the lens2cart reference catalogue (0030) ─────────────────────
-- Those 12 products used supplier-site images, not Optex's own stock photos.
-- Soft delete exactly as ProductsService.remove() does: is_active = false and
-- nothing else. No hard delete (order_items and the append-only stock_ledger
-- reference them), and stock is left as is, as remove() leaves it --
-- inactive products are already excluded from the storefront listing and
-- from place_order's cart checks (0032), and the units stay traceable.
-- Matched by image host, so it touches nothing else (seed's Classic Aviator
-- uses a /seed/ path).

update products
set    is_active = false
where  is_active
  and  exists (select 1 from unnest(images) as img where img like 'https://lens2cart.com/%');
