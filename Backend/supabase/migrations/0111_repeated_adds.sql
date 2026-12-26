-- ─────────────────────────────────────────────────────────────────────────────
-- 0111_repeated_adds.sql
--
-- Two rare gaps in "Add to cart" (0110).
--
-- 1. An add whose answer was lost is sent again under its id, and the server
--    answers with the cart instead of adding twice. By then the line may have
--    been ordered or taken out on another device, and the customer's new press
--    is then a new add. Only the client can tell a new press from its own
--    automatic second try, but it could only look for the product: the same
--    frame with other lenses in the cart passed for the one that was gone, and
--    the shop said "added" to an add that never happened. `cart_add_requests`
--    now remembers what each request added, so the API can say whether exactly
--    that is still in the cart.
--
-- 2. When "Change lenses" turned another line into the one being added, at the
--    same moment, the two were joined with least(…, 100): units over 100 were
--    dropped without a word. The add now starts over, finds that line, and is
--    refused over 100 like any other.
--
-- Additive: `add_cart_item()` keeps its signature and its answers, so the API
-- version before this one runs on it unchanged. The API version that comes with
-- it reads the new columns, so apply it first. Rows from before stay without a
-- product; the API then says nothing and clients look for the product as before.
-- Idempotent.
-- ─────────────────────────────────────────────────────────────────────────────

set search_path = public;

-- No foreign key: a deleted product takes its cart lines with it, and "it is no
-- longer in the cart" is then the right answer.
alter table public.cart_add_requests add column if not exists product_id uuid;
alter table public.cart_add_requests add column if not exists lens_option jsonb;

comment on column public.cart_add_requests.product_id is
  'What the request added (0111), with lens_option as stored on the line. Null on rows from before 0111.';

create or replace function public.add_cart_item(
  p_cart_id      uuid,
  p_product_id   uuid,
  p_quantity     integer,
  p_lens_option  jsonb,
  p_request_id   text default null
)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_lens   jsonb := nullif(p_lens_option, 'null'::jsonb);
  v_line   cart_items;
begin
  if p_cart_id is null then
    return null;
  end if;

  -- One add at a time per cart. An advisory lock rather than a lock on the
  -- carts row: place_order locks the cart's lines first and that row last, so
  -- taking them in the other order here could deadlock with a checkout.
  perform pg_advisory_xact_lock(hashtextextended('add_cart_item:' || p_cart_id::text, 0));

  if p_request_id is not null then
    insert into cart_add_requests (cart_id, request_id, product_id, lens_option)
    values (p_cart_id, p_request_id, p_product_id, v_lens)
    on conflict do nothing;
    if not found then
      return false;
    end if;

    delete from cart_add_requests
     where cart_id = p_cart_id
       and created_at < now() - interval '90 days';
  end if;

  if p_quantity is null or p_quantity not between 1 and 100 then
    raise exception 'Cart quantity cannot exceed 100 items.';
  end if;

  loop
    -- FOR UPDATE waits for a checkout that holds the line; if that empties the
    -- cart, no line is found and a new one is started.
    select * into v_line
      from cart_items
     where cart_id = p_cart_id
       and product_id = p_product_id
       and lens_option is not distinct from v_lens
     order by id
     limit 1
       for update;

    if found then
      if v_line.quantity + p_quantity > 100 then
        raise exception 'Cart quantity cannot exceed 100 items.';
      end if;
      update cart_items set quantity = quantity + p_quantity where id = v_line.id;
      return true;
    end if;

    insert into cart_items (cart_id, product_id, quantity, lens_option)
    values (p_cart_id, p_product_id, p_quantity, v_lens)
    on conflict (cart_id, product_id, lens_option) do nothing;
    if found then
      return true;
    end if;
    -- "Change lenses" has just turned another line into this one: add to that.
  end loop;
end;
$$;

revoke all on function public.add_cart_item(uuid, uuid, integer, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.add_cart_item(uuid, uuid, integer, jsonb, text)
  to service_role;
