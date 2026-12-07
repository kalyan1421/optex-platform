-- ─────────────────────────────────────────────────────────────────────────────
-- 0090 — `partially_refunded` payment status (wave 4, ops & finance).
--
-- Optex does not refund automatically (no provider refund calls). Staff record
-- a manual refund against an order (0091). A refund that leaves part of the
-- order total unrefunded makes the order `partially_refunded`; one that
-- clears it makes it `refunded` (that value exists since 0001).
--
-- On its own because a value added by ALTER TYPE ... ADD VALUE cannot be used
-- in the transaction that adds it. Later migrations compare
-- `payment_status::text`, so they never need the new label at parse time.
-- ─────────────────────────────────────────────────────────────────────────────

alter type public.payment_status add value if not exists 'partially_refunded';
