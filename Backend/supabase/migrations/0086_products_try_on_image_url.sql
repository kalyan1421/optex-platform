-- 0086_products_try_on_image_url.sql
--
-- Wave 4 (storefront follow-ups): try-on discoverability.
--
-- `products.try_on_image_url` (0001) has been empty since launch, while the
-- storefront's /try-on page works from a static manifest
-- (apps/web/lib/tryon-manifest.json, 24 frames). Filling the column lets the
-- admin product list show a "Try-on ready" badge and lets the API/mobile tell
-- which frames have a try-on asset without shipping the manifest.
--
-- The value is the storefront-relative path `/products/<slug>/tryon.webp`
-- (same convention as `products.images`, CONTRACTS C10): consumers resolve it
-- against the storefront origin. Matched on slug only; a slug in the list that
-- has no product row is simply skipped. Rows already holding a value are left
-- alone so a manually set asset is never overwritten. Idempotent.
--
-- When frames are added to the manifest, add their slugs here in a new
-- migration (or set the column from the admin product form).

update public.products p
   set try_on_image_url = '/products/' || p.slug || '/tryon.webp'
  from (values
  ('full-rim-browline-classic-eyeglasses-inmater-2707-navy-silver'),
  ('full-rim-browline-classic-eyeglasses-rhythm-blu-block-green-silver'),
  ('full-rim-cat-eye-classic-eyeglasses-black-green'),
  ('full-rim-cat-eye-classic-eyeglasses-blue-clear-gradient'),
  ('full-rim-geometric-classic-eyeglasses-havana-gold'),
  ('full-rim-rectangle-classic-eyeglasses-audience-904346-brown'),
  ('full-rim-rectangle-classic-eyeglasses-cyanide-2775-blue'),
  ('full-rim-rectangle-classic-eyeglasses-greyvorin-gj3088-black-silver'),
  ('full-rim-rectangle-classic-eyeglasses-horizon-blue'),
  ('full-rim-rectangle-classic-eyeglasses-john-miller-navy-silver'),
  ('full-rim-rectangle-classic-eyeglasses-titan-eye-plus-dh3195-gunmetal'),
  ('full-rim-rectangle-classic-eyeglasses-william-moscot-2511105-blue'),
  ('full-rim-rectangle-classic-eyeglasses-x-street-51006-burgundy'),
  ('full-rim-round-classic-eyeglasses-black-red'),
  ('full-rim-round-classic-eyeglasses-horizon-blue'),
  ('full-rim-round-classic-eyeglasses-muellers-ba22802-black'),
  ('full-rim-round-classic-eyeglasses-yugpme-202431-navy'),
  ('full-rim-round-kids-eyeglasses-giraffe-tr1004-transparent-blue'),
  ('full-rim-square-classic-eyeglasses-100108-blue'),
  ('full-rim-square-classic-eyeglasses-brown-clear-gradient'),
  ('full-rim-square-classic-eyeglasses-cyanide-7937-transparent-blue'),
  ('full-rim-square-classic-eyeglasses-david-jacobs-t-6021-navy-teal'),
  ('full-rim-wayfarer-classic-eyeglasses-black'),
  ('full-rim-wayfarer-classic-eyeglasses-black-blue')
  ) as m(slug)
 where p.slug = m.slug
   and (p.try_on_image_url is null or p.try_on_image_url = '');
