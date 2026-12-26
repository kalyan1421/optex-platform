-- ─────────────────────────────────────────────────────────────────────────────
-- 0110_request_ids.sql
--
-- Adding to the cart and sending a prescription become safe to repeat.
--
-- When the server does the work but its answer is lost (a time-out, a gateway's
-- 502), the customer or the app sends the same thing again and used to get it
-- twice: two units in the cart, two prescriptions in the review queue. Nothing
-- in the second request said it was the first one again.
--
-- Now the client makes one id per customer action and sends the same id on
-- every try (`?requestId=`). The database records it together with the work, in
-- one transaction, so the second try finds it and changes nothing. The id is
-- optional: app builds without it behave exactly as before.
--
-- What changes
--   1. `cart_add_requests` — the ids already carried out, per cart. They go
--      with the cart (and so with the account), and after 90 days.
--   2. `add_cart_item()` — one transaction for "record the id, then add or
--      increment the line". Adds to one cart run one at a time, so two copies
--      of a request arriving together cannot both pass the check. A refused add
--      (over 100 units) rolls the id back with it, so it can be tried again.
--      It also ends two older faults of the select-then-insert it replaces:
--      two simultaneous adds of a frame without lenses made two lines (null is
--      distinct from null in the unique key), and a line whose options came in
--      another key order was not found and then refused as a duplicate.
--   3. `prescriptions.request_id`, unique per customer.
--
-- Additive: the API version before this one runs on it unchanged. The API
-- version that comes with it needs it, so apply it first.
-- Idempotent.
-- ─────────────────────────────────────────────────────────────────────────────

set search_path = public;

-- 1. Adds already carried out.
create table if not exists public.cart_add_requests (
  cart_id     uuid not null references public.carts (id) on delete cascade,
  request_id  text not null check (char_length(request_id) between 8 and 100),
  created_at  timestamptz not null default now(),
  primary key (cart_id, request_id)
);

-- Service role only (0025 pattern): RLS on, no policies.
alter table public.cart_add_requests enable row level security;
revoke all on table public.cart_add_requests from public, anon, authenticated;
grant select, insert, delete on table public.cart_add_requests to service_role;

comment on table public.cart_add_requests is
  'Client-made ids of adds to a cart that were carried out (0110), so a repeated request is not carried out twice. Written only by add_cart_item(). Service role only.';

-- 2. Prescriptions.
alter table public.prescriptions add column if not exists request_id text;
alter table public.prescriptions drop constraint if exists prescriptions_request_id_length;
alter table public.prescriptions
  add constraint prescriptions_request_id_length
  check (request_id is null or char_length(request_id) between 8 and 100);

create unique index if not exists prescriptions_customer_request_id_key
  on public.prescriptions (customer_id, request_id)
  where request_id is not null;

comment on column public.prescriptions.request_id is
  'Client-made id of the request that stored this row (0110); null when the client sent none. Unique per customer.';

-- 3. Add to cart, once per request id.
--
-- True when the line was added, false when this id was already carried out,
-- null for a null cart (the readiness probe's no-op call).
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
    insert into cart_add_requests (cart_id, request_id)
    values (p_cart_id, p_request_id)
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
  else
    -- The conflict: "Change lenses" just turned another line into this one.
    insert into cart_items (cart_id, product_id, quantity, lens_option)
    values (p_cart_id, p_product_id, p_quantity, v_lens)
    on conflict (cart_id, product_id, lens_option)
      do update set quantity = least(cart_items.quantity + excluded.quantity, 100);
  end if;

  return true;
end;
$$;

revoke all on function public.add_cart_item(uuid, uuid, integer, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.add_cart_item(uuid, uuid, integer, jsonb, text)
  to service_role;
