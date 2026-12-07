-- ─────────────────────────────────────────────────────────────────────────────
-- 0084_health_data_consents.sql
--
-- R5 clinic follow-ups, part 3: health-data consent records, and account
-- deletion that keeps them anonymised.
--
-- WHAT IS STORED
--   One row per (customer, consent type, version) the customer accepted:
--   type, version, accepted_at, and the client it came from. The consent TEXT
--   lives with the API (`modules/consents/consent-texts.ts`), keyed by
--   version, so a row always points at exactly the wording that was shown.
--   A new version means every customer is asked again (once).
--
-- ACCOUNT DELETION
--   Consent rows are NOT deleted with the account; `customer_id` is cleared
--   and `anonymised_at` stamped. Rationale: Kenya's Data Protection Act 2019
--   s.32(1) puts the burden of proving consent on the data controller, and the
--   processing that consent covered (consultations, issued prescriptions kept
--   as clinical records) happened. Keeping "a customer accepted version X at
--   time T" — with nothing that identifies who — preserves that proof without
--   retaining personal data. Same reasoning in `AccountService`.
--
-- `delete_customer_account` is redefined from its latest definition (0078),
-- unchanged except for: (a) issued-prescription PDFs (`pdf_path`, 0066/0082)
-- are returned with the uploaded files so the API removes them from storage;
-- (b) the consent anonymisation above. Must run after 0078.
-- ─────────────────────────────────────────────────────────────────────────────

set search_path = public;

create table if not exists consents (
  id            uuid primary key default gen_random_uuid(),
  -- NULL once the customer deleted their account (anonymised, see above).
  customer_id   uuid references customers(id) on delete set null,
  consent_type  text not null check (consent_type in ('health_data')),
  version       text not null check (char_length(version) between 1 and 40),
  accepted_at   timestamptz not null default now(),
  source        text check (source is null or source in ('web', 'ios', 'android')),
  anonymised_at timestamptz,
  constraint consents_unique_acceptance unique (customer_id, consent_type, version)
);

create index if not exists consents_customer_idx on consents (customer_id, consent_type);

comment on table consents is
  'Consents a customer accepted (type + version + time). Anonymised, never deleted, on account deletion (DPA 2019 s.32 proof of consent).';

alter table consents enable row level security;
-- No policies: written and read only through the API.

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

  -- 0084: rendered PDFs of issued prescriptions are files too.
  select coalesce(array_agg(f) filter (where f is not null), '{}')
    into v_files
    from (
      select file_url as f from prescriptions
       where customer_id = p_customer_id and order_id is null
      union all
      select pdf_path as f from prescriptions
       where customer_id = p_customer_id and order_id is null
    ) files;

  delete from prescriptions where customer_id = p_customer_id and order_id is null;
  delete from eye_records          where customer_id = p_customer_id;
  delete from customer_addresses   where customer_id = p_customer_id;
  delete from wishlist_items       where customer_id = p_customer_id;
  delete from device_tokens        where customer_id = p_customer_id;
  delete from customer_notifications where customer_id = p_customer_id;
  delete from carts                where customer_id = p_customer_id;  -- cart_items cascade
  -- 0078: staff notes about the customer (0075) are personal data too.
  delete from customer_notes       where customer_id = p_customer_id;

  -- 0084: keep the proof that consent was given, drop who gave it.
  update consents
     set customer_id = null, anonymised_at = now()
   where customer_id = p_customer_id;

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
