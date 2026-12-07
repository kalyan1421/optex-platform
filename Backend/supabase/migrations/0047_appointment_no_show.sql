-- ─────────────────────────────────────────────────────────────────────────────
-- 0047_appointment_no_show.sql
--
-- Launch-readiness sprint C6: branches record a missed appointment as
-- `no_show` instead of overloading `cancelled` (which means "the slot was
-- given back") or leaving it `confirmed` forever. Set by staff only, via
-- `PATCH /api/admin/appointments/:id`.
--
-- IF NOT EXISTS makes this re-runnable. The value is deliberately not used in
-- this file: Postgres forbids using an enum value in the transaction that
-- added it (the migration runners wrap each file in one).
-- ─────────────────────────────────────────────────────────────────────────────

alter type appt_status add value if not exists 'no_show';
