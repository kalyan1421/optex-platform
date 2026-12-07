-- 0078_account_deletion_customer_notes.sql
--
-- C1 account deletion vs 0075's `customer_notes`. `delete_customer_account`
-- (0046) keeps the customer row (anonymised) because orders reference it, so
-- the ON DELETE CASCADE on `customer_notes.customer_id` never fires and staff
-- notes about a deleted customer would survive the deletion. This redefines
-- the function from its latest (and only) definition, 0046, unchanged except
-- for one added delete. Must run after 0075.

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
  -- 0078: staff notes about the customer (0075) are personal data too.
  delete from customer_notes       where customer_id = p_customer_id;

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
