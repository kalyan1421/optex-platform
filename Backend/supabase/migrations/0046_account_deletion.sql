-- ─────────────────────────────────────────────────────────────────────────────
-- 0046_account_deletion.sql
--
-- Launch-readiness sprint C1: customers can delete their account
-- (`POST /api/me/delete`). Required by both app stores and by Kenya's Data
-- Protection Act 2019 (right to erasure, s.40).
--
-- WHAT IS ERASED vs KEPT
--   Erased: profile details (name/email/phone), addresses, cart, wishlist,
--   device tokens, in-app notifications, eye records (self-reported clinical
--   intake), prescription uploads not attached to an order, guest contact
--   details on their appointments, and the sign-in itself (the API deletes the
--   auth user after this function commits).
--
--   Kept, detached from the person: orders, order lines and payment
--   transactions. They are tax/accounting records (KRA requires sales records
--   to be retained for five years — Tax Procedures Act 2015 s.23) and the
--   business's own ledger; what is removed from them is what identifies the
--   customer — the delivery contact on `orders.shipping` and the payer phone
--   on M-Pesa rows. Reviews stay published but now read "Deleted customer".
--   Prescriptions attached to an order are kept as part of that order's
--   clinical/fulfilment record.
--
-- WHY THE customers ROW STAYS
--   `orders.customer_id`, `appointments.customer_id` and `product_reviews`
--   reference it without ON DELETE, so it is anonymised in place and marked
--   `deleted_at`. `auth_user_id` is cleared FIRST, because it cascades from
--   `auth.users`: deleting the sign-in would otherwise try to delete this row.
--
-- Refuses (`open_orders`) while any order is still being fulfilled or awaiting
-- payment — the customer must be reachable until it is settled.
-- Returns the storage paths of deleted prescription files for the API to
-- remove from the private bucket.
-- ─────────────────────────────────────────────────────────────────────────────

alter table customers add column if not exists deleted_at timestamptz;

comment on column customers.deleted_at is
  'C1: set when the customer deleted their account. The row is kept (anonymised) because orders reference it.';

create or replace function delete_customer_account(p_customer_id uuid)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_files text[];
begin
  perform 1 from customers where id = p_customer_id for update;
  if not found then
    raise exception 'customer_not_found';
  end if;

  if exists (
    select 1 from orders
     where customer_id = p_customer_id
       and status in ('pending_payment', 'received', 'processing', 'dispatched')
  ) then
    raise exception 'open_orders';
  end if;

  select coalesce(array_agg(file_url) filter (where file_url is not null), '{}')
    into v_files
    from prescriptions
   where customer_id = p_customer_id and order_id is null;

  delete from prescriptions where customer_id = p_customer_id and order_id is null;
  delete from eye_records          where customer_id = p_customer_id;
  delete from customer_addresses   where customer_id = p_customer_id;
  delete from wishlist_items       where customer_id = p_customer_id;
  delete from device_tokens        where customer_id = p_customer_id;
  delete from customer_notifications where customer_id = p_customer_id;
  delete from carts                where customer_id = p_customer_id;  -- cart_items cascade

  update appointments
     set contact_name = null, contact_phone = null,
         status = case when status in ('pending', 'confirmed', 'rescheduled')
                        and scheduled_at > now() then 'cancelled'::appt_status
                       else status end
   where customer_id = p_customer_id;

  -- Keep the order (amounts, items, city/county for tax), drop who it was for.
  update orders
     set shipping = case
           when shipping is null then null
           else (shipping - 'name' - 'phone' - 'address' - 'postal')
                || jsonb_build_object('redacted', true)
         end
   where customer_id = p_customer_id;

  update mpesa_transactions t
     set customer_phone = null,
         raw = case when t.raw is null then null else t.raw - 'callback' end
    from orders o
   where o.id = t.order_id and o.customer_id = p_customer_id;

  update customers
     set auth_user_id   = null,
         full_name      = 'Deleted customer',
         email          = null,
         phone          = null,
         deleted_at     = now(),
         deactivated_at = coalesce(deactivated_at, now())
   where id = p_customer_id;

  return jsonb_build_object('prescription_files', to_jsonb(v_files));
end;
$$;

revoke all on function delete_customer_account(uuid) from public, anon, authenticated;
grant execute on function delete_customer_account(uuid) to service_role;
