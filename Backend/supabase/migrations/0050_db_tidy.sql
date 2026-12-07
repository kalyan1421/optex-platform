-- ─────────────────────────────────────────────────────────────────────────────
-- 0050_db_tidy.sql
--
-- Launch-readiness sprint DB tidy. Every write in the system goes through the
-- API's service-role client (0009 "RLS is defense-in-depth"), so policies that
-- still let the anon/authenticated roles WRITE through PostgREST directly are
-- unused doors. Closing them changes nothing for the apps.
--
--  1. "promos: validate at checkout" let ANY caller (anon included) list every
--     active promo code — the codes themselves are the secret. Promo
--     validation is the API's `POST /promo/validate`; nothing reads the table
--     directly (the storefront stopped in the F-series audit).
--  2. Customer INSERT on orders / order_items / prescriptions: orders are only
--     created by `place_order` and prescriptions only by the API upload, both
--     service-role. A direct insert skipped stock, pricing and file checks.
--  3. "customers update self" let a signed-in customer rewrite any column of
--     their own row via PostgREST — including `deactivated_at` / `deleted_at`
--     and `auth_user_id`. Profile edits are `PATCH /api/me`. Dropped, along
--     with "customers insert self" (the 0004 trigger and the API create rows).
--  4. EXECUTE on `notify_all_customers` (mass in-app notification),
--     `throttler_hit` and `throttler_sweep` revoked from public/anon/
--     authenticated: none is SECURITY DEFINER, but a function callable over
--     PostgREST is an RPC endpoint, and these are API-internal.
--  5. Indexes for the hot foreign keys the payment and stock paths filter on,
--     and drop `orders_customer_id_idx` (0005), an exact duplicate of
--     `orders_customer_idx` (0001) that only cost write time.
--
-- Idempotent: IF EXISTS / IF NOT EXISTS throughout.
-- ─────────────────────────────────────────────────────────────────────────────

drop policy if exists "promos: validate at checkout" on promo_codes;

drop policy if exists "customer creates own order"       on orders;
drop policy if exists "customer inserts own order items" on order_items;
drop policy if exists "customer uploads own script"      on prescriptions;

drop policy if exists "customers update self" on customers;
drop policy if exists "customers insert self" on customers;

do $$
begin
  if to_regprocedure('notify_all_customers(text, text, text, text)') is not null then
    revoke execute on function notify_all_customers(text, text, text, text) from public, anon, authenticated;
    grant  execute on function notify_all_customers(text, text, text, text) to service_role;
  end if;
  if to_regprocedure('throttler_hit(text, bigint, integer, bigint)') is not null then
    revoke execute on function throttler_hit(text, bigint, integer, bigint) from public, anon, authenticated;
    grant  execute on function throttler_hit(text, bigint, integer, bigint) to service_role;
  end if;
  if to_regprocedure('throttler_sweep()') is not null then
    revoke execute on function throttler_sweep() from public, anon, authenticated;
    grant  execute on function throttler_sweep() to service_role;
  end if;
end $$;

create index if not exists mpesa_transactions_order_id_idx   on mpesa_transactions (order_id);
create index if not exists pesapal_transactions_order_id_idx on pesapal_transactions (order_id);
create index if not exists inventory_branch_id_idx           on inventory (branch_id);

drop index if exists orders_customer_id_idx;
