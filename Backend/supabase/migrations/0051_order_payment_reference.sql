-- 0051 — orders.payment_reference (launch-readiness; web confirmation/receipt)
--
-- One customer-facing proof-of-payment string per order, so the storefront
-- and the receipt do not have to know which provider column to read:
--   M-Pesa  → the M-Pesa receipt (e.g. `SLK4H7X2QP`)
--   Pesapal → Pesapal's confirmation code
--   COD     → `COD-<order_number>` once staff record the cash
--   mock    → `MOCK…` (PAYMENTS_MODE=mock)
-- Written by the API when an order is credited (PaymentsService.creditOrder)
-- or cash is recorded (OrdersService.markCodCollected). Null until paid.

alter table orders add column if not exists payment_reference text;

comment on column orders.payment_reference is
  'Customer-facing payment proof: M-Pesa receipt, Pesapal confirmation code, COD-<order_number>, or MOCK… in test mode. Null until paid.';

-- Backfill already-paid orders from what is on record.
update orders o
   set payment_reference = case
         when o.payment_method = 'cod' then 'COD-' || o.order_number
         when o.payment_method = 'mpesa' then o.mpesa_ref
         when o.payment_method = 'pesapal' then o.pesapal_id
       end
 where o.payment_status = 'paid'
   and o.payment_reference is null;
