-- ─────────────────────────────────────────────────────────────────────────────
-- 0049_storage_upload_limits.sql
--
-- Launch-readiness security item: put size and type limits on the storage
-- buckets themselves, not only in the API.
--
-- The API now caps product and banner images at 5 MB with a JPEG/PNG/WebP/GIF
-- allow-list checked against the file's magic bytes, and prescriptions at
-- 10 MB PDF/JPEG/PNG. Storage enforcing the same limits means a leaked
-- service-role key, a future code path or a direct Storage API call cannot
-- park an SVG (script) or a 2 GB file in a PUBLIC bucket served from our
-- domain. Values match the API so neither side rejects what the other allows.
--
-- Idempotent: plain UPDATEs to fixed values. `tryon-assets` is left alone —
-- Phase 3 (virtual try-on) will define what it holds.
-- ─────────────────────────────────────────────────────────────────────────────

update storage.buckets
   set file_size_limit    = 5 * 1024 * 1024,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
 where id in ('product-images', 'promo-banners');

update storage.buckets
   set file_size_limit    = 10 * 1024 * 1024,
       allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png']
 where id = 'prescriptions';
