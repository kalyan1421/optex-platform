-- 0107 · SPEC-12 F: zone, pickup-station and same-day delivery fees.
--
-- MERGE NOTE
--   The place_order body below is 0059's verbatim (which carries 0056 and
--   0039) EXCEPT the blocks marked `-- [0107]`:
--     [0107-a] a 6th parameter `p_delivery jsonb DEFAULT NULL`
--              ({"stationId": uuid|null, "sameDay": bool}). The default keeps
--              every existing 5-argument caller working unchanged.
--     [0107-b] the fee comes from `delivery_quote()` instead of the 2-argument
--              `delivery_fee_kes()`; the address county is read from p_shipping.
--     [0107-c] the order stores delivery_zone_id, pickup_station_id and
--              same_day_delivery (0106).
--   Nothing else in place_order changes. Any later redefinition must keep
--   0039, 0056, 0059 and 0107.
--
-- HARD RULE
--   With no ACTIVE zone, `delivery_quote()` returns exactly what 0059's
--   `delivery_fee_kes(subtotal, option)` returns: delivery_settings' flat fee
--   (KES 300, free from KES 5,000), 0 for branch pickup. Same-day and pickup
--   stations are refused then (there is nothing to price them with). Proved
--   by apps/api/test/delivery-zones.e2e-spec.ts.
--
-- FEE RULES (`delivery_quote`)
--   pickup   branch pickup: 0 (refused when pickup_in_store is off). Unchanged.
--   station  the station's zone fee; 0 when subtotal >= zone.free_from_kes.
--   delivery the first active zone (by name, then id) listing the address
--            county: zone fee as above, plus same_day_fee_kes when same-day is
--            chosen and allowed (zone.same_day_available and Nairobi time before
--            same_day_cutoff). No zone lists the county: the flat fee rule.
--   Mirrored for display by `GET /api/delivery/options` + the client helpers.
--
-- Wrapped in one transaction: the 5-argument place_order is dropped and the
-- 6-argument one created atomically, so a concurrent checkout never finds no
-- function.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

-- ─── delivery_quote ──────────────────────────────────────────────────────────
create or replace function public.delivery_quote(
  p_subtotal        numeric,
  p_delivery_option text,
  p_county          text,
  p_station_id      uuid,
  p_same_day        boolean,
  p_at              timestamptz default now()
)
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare
  v_fee      numeric;
  v_zone     delivery_zones%rowtype;
  v_station  pickup_stations%rowtype;
  v_key      text := delivery_county_key(p_county);
  v_same_day boolean := coalesce(p_same_day, false);
begin
  if p_delivery_option = 'pickup' then
    if v_same_day then
      raise exception 'Same-day delivery is only available for home delivery.';
    end if;
    -- Unchanged 0059 rule (raises when store pickup is switched off).
    return jsonb_build_object('fee_kes', delivery_fee_kes(p_subtotal, 'pickup'),
                              'zone_id', null, 'station_id', null, 'same_day', false);
  end if;

  if p_delivery_option = 'station' then
    if v_same_day then
      raise exception 'Same-day delivery is only available for home delivery.';
    end if;
    select s.* into v_station
    from pickup_stations s
    join delivery_zones z on z.id = s.zone_id and z.active
    where s.id = p_station_id and s.active;
    if not found then
      raise exception 'That pickup station is not available. Please choose another delivery option.';
    end if;
    select * into v_zone from delivery_zones where id = v_station.zone_id;
    v_fee := case when v_zone.free_from_kes is not null and p_subtotal >= v_zone.free_from_kes
                  then 0 else v_zone.fee_kes end;
    return jsonb_build_object('fee_kes', v_fee, 'zone_id', v_zone.id,
                              'station_id', v_station.id, 'same_day', false);
  end if;

  -- Home delivery (any other option value, as in 0059).
  if v_key is not null then
    select z.* into v_zone
    from delivery_zones z
    where z.active
      and exists (select 1 from unnest(z.counties) c where delivery_county_key(c) = v_key)
    order by z.name, z.id
    limit 1;
  end if;

  if v_zone.id is null then
    if v_same_day then
      raise exception 'Same-day delivery is not available for this address.';
    end if;
    -- No zone covers this county (or none is active): today's flat fee, exactly.
    return jsonb_build_object('fee_kes', delivery_fee_kes(p_subtotal, 'delivery'),
                              'zone_id', null, 'station_id', null, 'same_day', false);
  end if;

  v_fee := case when v_zone.free_from_kes is not null and p_subtotal >= v_zone.free_from_kes
                then 0 else v_zone.fee_kes end;

  if v_same_day then
    if not v_zone.same_day_available then
      raise exception 'Same-day delivery is not available for this address.';
    end if;
    if v_zone.same_day_cutoff is not null
       and (p_at at time zone 'Africa/Nairobi')::time >= v_zone.same_day_cutoff then
      raise exception 'Same-day delivery has closed for today (orders before %). Please choose standard delivery.',
        to_char(v_zone.same_day_cutoff, 'HH24:MI');
    end if;
    v_fee := v_fee + coalesce(v_zone.same_day_fee_kes, 0);
  end if;

  return jsonb_build_object('fee_kes', v_fee, 'zone_id', v_zone.id,
                            'station_id', null, 'same_day', v_same_day);
end;
$$;

revoke all on function public.delivery_quote(numeric, text, text, uuid, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.delivery_quote(numeric, text, text, uuid, boolean, timestamptz) to service_role;

-- ─── delivery_fee_kes, extended ──────────────────────────────────────────────
-- The 2-argument form (0059) is kept unchanged; this overload adds the zone,
-- station and same-day inputs and returns just the fee.
create or replace function public.delivery_fee_kes(
  p_subtotal        numeric,
  p_delivery_option text,
  p_county          text,
  p_station_id      uuid,
  p_same_day        boolean,
  p_at              timestamptz default now()
)
returns numeric
language sql
stable
security definer set search_path = public
as $$
  select (delivery_quote(p_subtotal, p_delivery_option, p_county, p_station_id, p_same_day, p_at)->>'fee_kes')::numeric;
$$;

revoke all on function public.delivery_fee_kes(numeric, text, text, uuid, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.delivery_fee_kes(numeric, text, text, uuid, boolean, timestamptz) to service_role;

-- ─── place_order ─────────────────────────────────────────────────────────────
drop function if exists public.place_order(uuid, text, jsonb, text, text);

CREATE OR REPLACE FUNCTION place_order(
  p_customer_id     uuid,
  p_payment_method  text,
  p_shipping        jsonb,
  p_delivery_option text,
  p_promo_code      text,
  -- [0107-a] {"stationId": uuid|null, "sameDay": bool}; NULL = neither.
  p_delivery        jsonb DEFAULT NULL
)
RETURNS orders
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_cart_id      uuid;
  v_auth_user_id uuid;
  v_subtotal     numeric(10,2);
  v_promo        promo_codes%ROWTYPE;
  v_applied_code text := NULL;
  v_promo_base   numeric(10,2) := 0;
  v_discount     numeric(10,2) := 0;
  v_taxable_base numeric(10,2);
  v_vat          numeric(10,2);
  v_shipping     numeric(10,2);
  v_total        numeric(10,2);
  v_status       order_status;
  v_order        orders%ROWTYPE;
  v_now          timestamptz := now();
  v_short        record;
  v_line         record;
  v_branch_id    uuid;
  v_deleted_at   timestamptz;
  v_quote        jsonb;  -- [0107-b]
BEGIN
  -- 0056: serialise with delete_customer_account (0046), which locks the same
  -- row FOR UPDATE. Whichever commits first wins: a deletion that got there
  -- first is seen here as deleted_at; a checkout that got there first leaves
  -- an open order, which the deletion then refuses on ('open_orders').
  SELECT cu.deleted_at INTO v_deleted_at
  FROM customers cu WHERE cu.id = p_customer_id
  FOR SHARE;
  IF NOT FOUND OR v_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'This account has been deleted.';
  END IF;

  SELECT c.id, cu.auth_user_id INTO v_cart_id, v_auth_user_id
  FROM carts c
  JOIN customers cu ON cu.id = p_customer_id
  WHERE c.customer_id = p_customer_id;
  IF v_cart_id IS NULL THEN
    RAISE EXCEPTION 'Your cart is empty.';
  END IF;

  PERFORM id FROM cart_items WHERE cart_id = v_cart_id FOR UPDATE;

  PERFORM i.product_id
  FROM   inventory i
  JOIN   branches b ON b.id = i.branch_id AND b.is_active
  WHERE  i.product_id IN (SELECT ci.product_id FROM cart_items ci WHERE ci.cart_id = v_cart_id)
  ORDER  BY i.product_id, i.branch_id
  FOR UPDATE OF i;

  SELECT p.name AS product_name, ci.quantity AS wanted, coalesce(s.available, 0) AS available
  INTO   v_short
  FROM   cart_items ci
  JOIN   products p ON p.id = ci.product_id AND p.is_active
  LEFT JOIN LATERAL (
    SELECT sum(i.stock)::int AS available
    FROM   inventory i
    JOIN   branches b ON b.id = i.branch_id AND b.is_active
    WHERE  i.product_id = ci.product_id
  ) s ON true
  WHERE  ci.cart_id = v_cart_id AND ci.quantity > coalesce(s.available, 0)
  ORDER  BY p.name LIMIT  1;

  IF FOUND THEN
    RAISE EXCEPTION 'insufficient_stock:%:%:%', v_short.product_name, v_short.wanted, v_short.available;
  END IF;

  -- [0059-a] Price every line once, lenses included, into a temp table the
  -- subtotal, promo base and order_items insert all read. Invalid lens
  -- choices RAISE here, before anything is written.
  IF to_regclass('pg_temp.place_order_lines') IS NULL THEN
    CREATE TEMP TABLE place_order_lines (
      cart_item_id uuid, product_id uuid, category_id uuid, quantity int,
      frame_price numeric(10,2), lens_price numeric(10,2), lens_snapshot jsonb, lens_option jsonb
    ) ON COMMIT DROP;
  ELSE
    DELETE FROM pg_temp.place_order_lines;
  END IF;

  INSERT INTO pg_temp.place_order_lines
  SELECT ci.id, ci.product_id, p.category_id, ci.quantity, p.price_kes,
         coalesce((snap.s->>'lens_price_kes')::numeric, 0), snap.s, ci.lens_option
  FROM   cart_items ci
  JOIN   products p ON p.id = ci.product_id AND p.is_active
  CROSS JOIN LATERAL (SELECT lens_selection_snapshot(ci.lens_option->'lens', p_customer_id) AS s) snap
  WHERE  ci.cart_id = v_cart_id;

  SELECT round(coalesce(sum((l.frame_price + l.lens_price) * l.quantity), 0), 2) INTO v_subtotal
  FROM pg_temp.place_order_lines l;
  -- [/0059-a]

  IF v_subtotal IS NULL OR v_subtotal <= 0 THEN
    RAISE EXCEPTION 'Your cart is empty or contains only unavailable products.';
  END IF;

  IF p_promo_code IS NOT NULL AND length(btrim(p_promo_code)) > 0 THEN
    SELECT * INTO v_promo FROM promo_codes WHERE code = btrim(p_promo_code) FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Promo code not found.'; END IF;
    IF NOT v_promo.is_active THEN RAISE EXCEPTION 'This promo code is no longer active.'; END IF;
    IF v_promo.starts_at IS NOT NULL AND v_promo.starts_at > v_now THEN RAISE EXCEPTION 'This promo code is not yet valid.'; END IF;
    IF v_promo.expires_at IS NOT NULL AND v_promo.expires_at < v_now THEN RAISE EXCEPTION 'This promo code has expired.'; END IF;
    IF v_promo.max_uses IS NOT NULL AND v_promo.uses >= v_promo.max_uses THEN RAISE EXCEPTION 'This promo code has reached its usage limit.'; END IF;

    IF v_promo.category_id IS NULL THEN
      v_promo_base := v_subtotal;
    ELSE
      -- [0059-a] category base includes the lenses fitted to those frames.
      SELECT round(coalesce(sum((l.frame_price + l.lens_price) * l.quantity), 0), 2) INTO v_promo_base
      FROM pg_temp.place_order_lines l
      WHERE l.category_id = v_promo.category_id;
    END IF;

    IF v_promo_base <= 0 THEN RAISE EXCEPTION 'This promo code does not apply to any item in your cart.'; END IF;

    IF v_promo.discount_type = 'percent' THEN
      v_discount := round((v_promo_base * v_promo.value) / 100, 2);
    ELSE
      v_discount := round(v_promo.value, 2);
    END IF;
    v_discount := round(least(greatest(v_discount, 0), v_promo_base), 2);
    v_applied_code := v_promo.code;
  END IF;

  v_taxable_base := round(v_subtotal - v_discount, 2);
  v_vat          := round(v_taxable_base * 0.16, 2);
  -- [0059-b] configurable fee (0058 delivery_settings), was a literal 300.
  -- [0107-b] zone / station / same-day aware; identical to 0059 with no zones.
  v_quote        := delivery_quote(
                      v_subtotal, p_delivery_option, p_shipping->>'county',
                      nullif(p_delivery->>'stationId', '')::uuid,
                      coalesce((p_delivery->>'sameDay')::boolean, false),
                      v_now);
  v_shipping     := round((v_quote->>'fee_kes')::numeric, 2);
  v_total        := round(v_taxable_base + v_vat + v_shipping, 2);

  v_status := CASE WHEN p_payment_method = 'cod' THEN 'received'::order_status ELSE 'pending_payment'::order_status END;

  INSERT INTO orders (
    customer_id, subtotal_kes, discount_kes, vat_kes, shipping_kes, total_kes,
    status, payment_method, payment_status, promo_code, shipping,
    delivery_zone_id, pickup_station_id, same_day_delivery  -- [0107-c]
  )
  VALUES (
    p_customer_id, v_subtotal, v_discount, v_vat, v_shipping, v_total,
    v_status, p_payment_method::payment_method, 'pending'::payment_status,
    v_applied_code, p_shipping,
    (v_quote->>'zone_id')::uuid, (v_quote->>'station_id')::uuid,
    coalesce((v_quote->>'same_day')::boolean, false)  -- [0107-c]
  )
  RETURNING * INTO v_order;

  -- [0059-c] unit price = frame + lens; lens part and snapshot kept beside it.
  INSERT INTO order_items (order_id, product_id, quantity, unit_price_kes, lens_option, lens_price_kes, lens_selection)
  SELECT v_order.id, l.product_id, l.quantity, l.frame_price + l.lens_price, l.lens_option, l.lens_price, l.lens_snapshot
  FROM pg_temp.place_order_lines l;

  -- [0059-d] link the selected prescription(s) to this order.
  UPDATE prescriptions pr
  SET    order_id = v_order.id
  WHERE  pr.customer_id = p_customer_id
  AND    pr.order_id IS NULL
  AND    pr.id IN (
           SELECT (l.lens_snapshot->>'prescription_id')::uuid
           FROM pg_temp.place_order_lines l
           WHERE l.lens_snapshot->>'prescription_id' IS NOT NULL
         );
  -- [/0059-c,d]

  FOR v_line IN
    SELECT oi.id AS order_item_id, oi.product_id, oi.quantity AS qty
    FROM order_items oi
    WHERE oi.order_id = v_order.id
    ORDER BY oi.product_id, oi.id
  LOOP
    PERFORM deduct_stock_fifo(v_line.product_id, v_line.qty, v_line.order_item_id, v_auth_user_id, 'customer');
  END LOOP;

  -- Stamp the fulfilling branch now that the stock movements exist. This reads
  -- back what deduct_stock_fifo just wrote rather than deciding anything: the
  -- ledger already records, per unit, which branch it left.
  v_branch_id := order_fulfilling_branch(v_order.id);
  IF v_branch_id IS NOT NULL THEN
    UPDATE orders SET branch_id = v_branch_id, updated_at = now()
    WHERE  id = v_order.id
    RETURNING * INTO v_order;
  END IF;

  IF v_applied_code IS NOT NULL THEN
    PERFORM increment_promo_uses(v_applied_code);
  END IF;

  DELETE FROM cart_items WHERE cart_id = v_cart_id;
  UPDATE carts SET promo_code = NULL WHERE id = v_cart_id;

  RETURN v_order;
END;
$$;


revoke all on function public.place_order(uuid, text, jsonb, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.place_order(uuid, text, jsonb, text, text, jsonb) to service_role;

commit;
