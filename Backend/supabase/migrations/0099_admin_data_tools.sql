-- ─────────────────────────────────────────────────────────────────────────────
-- 0099 — Admin data tools (SPEC-12 B).
--
-- 1. products.colour: the product CSV import has a colour column and the
--    catalogue had nowhere to keep it (colour lived only inside the name).
--
-- 2. products.image_variants: resized WebP copies of each uploaded image.
--    Shape: { "<main image url>": { "original": url, "1200": url, "800": url,
--    "400": url, "200": url } }. The main URL (the 1200 copy) is what goes in
--    `images[]`, so every existing reader keeps working; a reader that wants a
--    smaller copy looks the main URL up here. Images that predate this (the
--    owner frames under /products/... in apps/web/public) have no entry and are
--    used as they are.
--
-- 3. import_products(rows, actor, role): the commit step of the product CSV
--    import. The API validates the file first (dry run) and only calls this
--    with a clean set; this function still runs every row in ONE transaction,
--    so any database-level failure (a slug taken in the meantime, a check
--    constraint) rolls the whole import back. Upserts by sku.
--
--    Row shape (keys absent = "leave unchanged" on update):
--      { "sku", "name", "slug", "category_id", "price_kes",
--        "gender"?, "frame_shape"?, "frame_material"?, "colour"?, "is_active"?,
--        "stock"?: [{ "branch_id": uuid, "qty": int }] }
--
--    Stock is OPENING stock and only applies to products this import creates:
--    one product_serials row per unit plus a stock_ledger 'received' row with
--    reference_type 'opening_stock', and the inventory cache bumped — exactly
--    how 0055 recorded the owner frames, and for the same reason it does not go
--    through a GRN (purchase cost unknown; 0026 never fabricates cost). Stock
--    for an existing product is changed through Inventory (GRN / adjustment),
--    never by overwriting the cache, so the ledger stays the source of truth;
--    the API reports such cells as warnings and does not send them.
--
--    Serial numbers are <SKU>-IMP-0001…; serial_number is UNIQUE, so a clash
--    raises and rolls the import back rather than skipping units silently.
--
-- Idempotent.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.products add column if not exists colour text;
alter table public.products add column if not exists image_variants jsonb not null default '{}'::jsonb;

comment on column public.products.colour is 'Frame colour (SPEC-12 B product import).';
comment on column public.products.image_variants is
  'Resized WebP copies per main image URL: { url: { original, 1200, 800, 400, 200 } } (SPEC-12 B).';

create or replace function public.import_products(
  p_rows       jsonb,
  p_actor_id   uuid,
  p_actor_role text
)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_row      jsonb;
  v_stock    jsonb;
  v_id       uuid;
  v_sku      text;
  v_created  int := 0;
  v_updated  int := 0;
  v_units    int := 0;
  v_qty      int;
  v_branch   uuid;
  v_serial   uuid;
  v_n        int;
  v_ids      jsonb := '[]'::jsonb;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'import_products: rows must be a JSON array' using errcode = '22023';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_sku := nullif(btrim(v_row->>'sku'), '');
    if v_sku is null then
      raise exception 'import_products: a row has no sku' using errcode = '22023';
    end if;

    select id into v_id from products where sku = v_sku for update;

    if v_id is null then
      insert into products (
        sku, slug, name, category_id, price_kes,
        gender, frame_shape, frame_material, colour, is_active
      ) values (
        v_sku,
        v_row->>'slug',
        v_row->>'name',
        (v_row->>'category_id')::uuid,
        (v_row->>'price_kes')::numeric,
        v_row->>'gender',
        v_row->>'frame_shape',
        v_row->>'frame_material',
        v_row->>'colour',
        coalesce((v_row->>'is_active')::boolean, true)
      )
      returning id into v_id;
      v_created := v_created + 1;

      -- Opening stock (new products only; see header).
      if jsonb_typeof(v_row->'stock') = 'array' then
        v_n := 0;
        for v_stock in select value from jsonb_array_elements(v_row->'stock') loop
          v_branch := (v_stock->>'branch_id')::uuid;
          v_qty := coalesce((v_stock->>'qty')::int, 0);
          if v_qty < 0 then
            raise exception 'import_products: negative stock for %', v_sku using errcode = '22023';
          end if;
          if v_qty = 0 then
            continue;
          end if;
          for i in 1..v_qty loop
            v_n := v_n + 1;
            insert into product_serials (product_id, serial_number, status, current_branch_id, cost_price_kes, received_at)
            values (v_id, v_sku || '-IMP-' || lpad(v_n::text, 4, '0'), 'in_stock', v_branch, null, now())
            returning id into v_serial;

            insert into stock_ledger (serial_id, product_id, movement_type, to_branch_id, reference_type, reference_id, actor_user_id, actor_role)
            values (v_serial, v_id, 'received', v_branch, 'opening_stock', null, p_actor_id, p_actor_role);
          end loop;

          insert into inventory (product_id, branch_id, stock)
          values (v_id, v_branch, v_qty)
          on conflict (product_id, branch_id)
            do update set stock = inventory.stock + excluded.stock, updated_at = now();
          v_units := v_units + v_qty;
        end loop;
      end if;
    else
      update products set
        slug           = case when v_row ? 'slug' then v_row->>'slug' else slug end,
        name           = case when v_row ? 'name' then v_row->>'name' else name end,
        category_id    = case when v_row ? 'category_id' then (v_row->>'category_id')::uuid else category_id end,
        price_kes      = case when v_row ? 'price_kes' then (v_row->>'price_kes')::numeric else price_kes end,
        gender         = case when v_row ? 'gender' then v_row->>'gender' else gender end,
        frame_shape    = case when v_row ? 'frame_shape' then v_row->>'frame_shape' else frame_shape end,
        frame_material = case when v_row ? 'frame_material' then v_row->>'frame_material' else frame_material end,
        colour         = case when v_row ? 'colour' then v_row->>'colour' else colour end,
        is_active      = case when v_row ? 'is_active' then (v_row->>'is_active')::boolean else is_active end
      where id = v_id;
      v_updated := v_updated + 1;
    end if;

    v_ids := v_ids || jsonb_build_object('sku', v_sku, 'id', v_id);
    v_id := null;
  end loop;

  return jsonb_build_object(
    'created', v_created,
    'updated', v_updated,
    'stockUnits', v_units,
    'products', v_ids
  );
end;
$$;

revoke all on function public.import_products(jsonb, uuid, text) from public, anon, authenticated;
grant execute on function public.import_products(jsonb, uuid, text) to service_role;
