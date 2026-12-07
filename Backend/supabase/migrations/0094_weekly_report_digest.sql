-- ─────────────────────────────────────────────────────────────────────────────
-- 0094 — Weekly report digest setting (wave 4, ops & finance).
--
-- A Monday 07:00 (Africa/Nairobi) email to every active staff member whose
-- role holds `reports.read`: last week's revenue, orders, COD vs online, top 5
-- products, top 5 branches and the low-stock count. Branch-scoped roles get
-- their own branch's figures only, matching the Reports pages.
--
-- Off by default; toggled on the admin Reports page (permission
-- `settings.write`). The job is leader-elected like every cron (0021) and
-- dedupes per recipient per week, so a retry or a second replica is a no-op.
-- ─────────────────────────────────────────────────────────────────────────────

insert into public.app_settings (key, value, description) values
  ('reports.weekly_digest_enabled', 'false'::jsonb,
   'When true, a weekly report digest is emailed on Monday 07:00 Nairobi to staff whose role holds reports.read.')
on conflict (key) do nothing;
