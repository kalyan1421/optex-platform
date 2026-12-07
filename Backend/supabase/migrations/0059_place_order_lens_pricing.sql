-- 0059 · place_order prices lenses and the configurable delivery fee.
--
-- MERGE NOTE
--   The body below is 0056's place_order (= 0039 + the deleted-customer
--   FOR SHARE check, marked `-- 0056:`) verbatim EXCEPT the blocks marked
--   `-- [0059]`. Any later redefinition of place_order must keep both.
--
-- WHAT CHANGES
--   [0059-a] Each cart line's lens price is looked up server-side from
--            `lens_options` via `lens_selection_snapshot()` (ids from
--            cart_items.lens_option->'lens'; client prices never exist).
--            The line value is (frame price + lens price) × quantity, and that
--            feeds the subtotal and the category-scoped promo base.
--   [0059-b] Delivery fee from `delivery_settings` (0058) instead of the
--            literal 300: pickup → 0 (refused when pickup_in_store is off);
--            subtotal >= free_over_kes → 0; else flat_fee_kes. Stored in the
--            existing `orders.shipping_kes`.
--   [0059-c] order_items gets `unit_price_kes = frame + lens` (so every
--            existing line-total computation stays right), `lens_price_kes`,
--            and the frozen `lens_selection` snapshot.
--   [0059-d] A prescription the customer selected is linked to the order
--            (`prescriptions.order_id`) when it is not already linked.
-- ─────────────────────────────────────────────────────────────────────────────

-- ─── lens_selection_snapshot ─────────────────────────────────────────────────
-- Validates a cart line's lens choice and returns the priced snapshot, or NULL
-- for "no lens chosen". RAISEs a customer-readable message (P0001) for anything
-- the customer must fix — place_order surfaces those as 400s.
--
-- p_lens shape (written by the API): {"visionId": uuid, "coatingIds": [uuid],
--   "prescriptionId": uuid|null, "prescriptionLater": bool}
create or replace function lens_selection_snapshot(p_lens jsonb, p_customer_id uuid)
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare
  v_vision        lens_options%rowtype;
  v_coatings      jsonb := '[]'::jsonb;
  v_coating_total integer := 0;
  v_ids           uuid[];
  v_found         int;
  v_rx_id         uuid;
  v_rx_later      boolean;
begin
  if p_lens is null or jsonb_typeof(p_lens) <> 'object' or not (p_lens ? 'visionId') then
    return null;
  end if;

  select * into v_vision
  from lens_options
  where id = nullif(p_lens->>'visionId', '')::uuid and kind = 'vision' and active;
  if not found then
    raise exception 'A lens option in your cart is no longer available. Please choose your lenses again.';
  end if;

  select coalesce(array_agg(distinct x::uuid), '{}')
  into v_ids
  from jsonb_array_elements_text(coalesce(p_lens->'coatingIds', '[]'::jsonb)) as x;

  if cardinality(v_ids) > 0 then
    if v_vision.code = 'frame_only' then
      raise exception 'Lens coatings need a lens. Choose a lens type or remove the coatings.';
    end if;

    select count(*),
           coalesce(sum(price_kes), 0),
           coalesce(jsonb_agg(jsonb_build_object('id', id, 'code', code, 'name', name, 'price_kes', price_kes)
                              order by sort, name), '[]'::jsonb)
    into v_found, v_coating_total, v_coatings
    from lens_options
    where id = any(v_ids) and kind = 'coating' and active;

    if v_found <> cardinality(v_ids) then
      raise exception 'A lens coating in your cart is no longer available. Please choose your lenses again.';
    end if;
  end if;

  v_rx_id    := nullif(p_lens->>'prescriptionId', '')::uuid;
  v_rx_later := coalesce((p_lens->>'prescriptionLater')::boolean, false);

  if not v_vision.requires_prescription then
    v_rx_id := null;
    v_rx_later := false;
  elsif v_rx_id is not null then
    perform 1 from prescriptions where id = v_rx_id and customer_id = p_customer_id;
    if not found then
      raise exception 'The prescription selected for your lenses could not be found. Please choose it again.';
    end if;
    v_rx_later := false;
  elsif not v_rx_later then
    raise exception 'Your % lenses need a prescription. Upload one, pick a saved one, or choose to send it later.', v_vision.name;
  end if;

  return jsonb_build_object(
    'vision', jsonb_build_object('id', v_vision.id, 'code', v_vision.code, 'name', v_vision.name, 'price_kes', v_vision.price_kes),
    'coatings', v_coatings,
    'requires_prescription', v_vision.requires_prescription,
    'prescription_id', v_rx_id,
    'prescription_later', v_rx_later,
    'lens_price_kes', v_vision.price_kes + v_coating_total
  );
end;
$$;

revoke all on function lens_selection_snapshot(jsonb, uuid) from public, anon, authenticated;
grant execute on function lens_selection_snapshot(jsonb, uuid) to service_role;

-- ─── delivery_fee_kes ────────────────────────────────────────────────────────
-- The fee for a delivery option at a given subtotal. Mirrors
-- `computeDeliveryFee()` in apps/api/src/modules/lenses/lens-pricing.ts.
create or replace function delivery_fee_kes(p_subtotal numeric, p_delivery_option text)
returns numeric
language plpgsql
stable
security definer set search_path = public
as $$
declare
  v_s delivery_settings%rowtype;
begin
  select * into v_s from delivery_settings where id;
  if not found then
    -- Settings row missing (should not happen after 0058): the historic fee.
    return case when p_delivery_option = 'pickup' then 0 else 300 end;
  end if;
  if p_delivery_option = 'pickup' then
    if not v_s.pickup_in_store then
      raise exception 'Store pickup is not available right now. Please choose home delivery.';
    end if;
    return 0;
  end if;
  if v_s.free_over_kes is not null and p_subtotal >= v_s.free_over_kes then
    return 0;
  end if;
  return v_s.flat_fee_kes;
end;
$$;

revoke all on function delivery_fee_kes(numeric, text) from public, anon, authenticated;
grant execute on function delivery_fee_kes(numeric, text) to service_role;

-- ─── place_order ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION place_order(
  p_customer_id     uuid,
  p_payment_method  text,
  p_shipping        jsonb,
  p_delivery_option text,
  p_promo_code      text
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
  v_shipping     := round(delivery_fee_kes(v_subtotal, p_delivery_option), 2);
  v_total        := round(v_taxable_base + v_vat + v_shipping, 2);

  v_status := CASE WHEN p_payment_method = 'cod' THEN 'received'::order_status ELSE 'pending_payment'::order_status END;

  INSERT INTO orders (
    customer_id, subtotal_kes, discount_kes, vat_kes, shipping_kes, total_kes,
    status, payment_method, payment_status, promo_code, shipping
  )
  VALUES (
    p_customer_id, v_subtotal, v_discount, v_vat, v_shipping, v_total,
    v_status, p_payment_method::payment_method, 'pending'::payment_status,
    v_applied_code, p_shipping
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

revoke all on function place_order(uuid, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function place_order(uuid, text, jsonb, text, text) to service_role;
