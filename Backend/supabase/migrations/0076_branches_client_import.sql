-- ─────────────────────────────────────────────────────────────────────────────
-- 0076_branches_client_import.sql
--
-- Imports the client's branch list (Client Input Form, Section 3 "Branches &
-- Technical Access", docs/02-requirements/optex_requirements_client-input-form-
-- branches.xlsx) into `branches`.
--
-- WHAT THIS DOES
--
--   1. Adds two nullable columns:
--        town     — the town/city a branch is in, for grouping and the "q"
--                   search on the locator. The form has no town column; the
--                   values below are inferred from the branch name/address and
--                   are listed as an owner question.
--        maps_url — the Google Maps share link the client supplied per branch.
--                   The form gives NO coordinates, so this link is the only
--                   reliable way to send a customer to the right door until
--                   lat/lng are filled in. https-only by CHECK.
--
--   2. UPSERTs the 28 branches on `slug` (the stable unique key, derived from
--      the branch name). On conflict it refreshes name/address/town/phone/
--      hours/maps_url but never touches lat/lng, is_active, capacity or breaks
--      — those may already have been set by an admin and the form says nothing
--      about them. Nothing is deleted or deactivated: the three dev-seed
--      placeholder branches (nairobi-cbd, westlands, mombasa-road) are left
--      alone for the owner to retire from the admin panel.
--
-- DELIBERATE GAPS (owner questions, see the slice report)
--   * lat/lng stay NULL — nothing is geocoded automatically. Branches without
--     coordinates appear in the storefront/mobile list but not on the map.
--   * The form gives one time range per branch ("9am - 6pm") with no days.
--     It is applied Monday–Saturday; Sunday is stored as closed.
--   * "Karen" has no row number and reuses Donholm's exact Maps link, so its
--     maps_url is left NULL rather than sending customers to Donholm.
--   * Every branch carries the same phone (0700 897 007) — presumably a central
--     line. Manager names/phones are not imported (no column; manager phone is
--     "N/A" throughout).
--
-- Idempotent: safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────
set search_path = public;

alter table public.branches add column if not exists town text;
alter table public.branches add column if not exists maps_url text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'branches_maps_url_https'
  ) then
    alter table public.branches
      add constraint branches_maps_url_https check (maps_url is null or maps_url ~ '^https://');
  end if;
end $$;

comment on column public.branches.town is
  'Town/city of the branch (client form has no town column; initial values inferred in 0076).';
comment on column public.branches.maps_url is
  'Client-supplied Google Maps share link; used for directions when lat/lng are unknown.';

insert into public.branches (slug, name, address, town, phone, hours, maps_url)
values
  ('krishna-park', 'Krishna Park', 'Close to Doctor''s Park,3rd Parklands', 'Nairobi', '+254 700 897 007', '{"mon":["08:00","17:00"],"tue":["08:00","17:00"],"wed":["08:00","17:00"],"thu":["08:00","17:00"],"fri":["08:00","17:00"],"sat":["08:00","17:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/uaNySxj3Z8oc2q668'),  -- form row #1
  ('kcb-kencom', 'KCB Kencom', 'KCB clinic wing A', 'Nairobi', '+254 700 897 007', '{"mon":["09:00","17:00"],"tue":["09:00","17:00"],"wed":["09:00","17:00"],"thu":["09:00","17:00"],"fri":["09:00","17:00"],"sat":["09:00","17:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/RWed5kofaQSZqB9JA'),  -- form row #2
  ('mountain-mall', 'Mountain Mall', 'Ground floor opposite National bank', 'Nairobi', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/YTMppYpWD2SDeReM8'),  -- form row #3
  ('juja-city-mall', 'Juja City Mall', 'Ground floor opposite Bata shoes', 'Juja', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/KmBBJoQrLSWXsNUH8'),  -- form row #4
  ('highridge', 'Highridge', 'Icon Plaza, 3rd Parklands', 'Nairobi', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://share.google/ZXoYNTMMIB8bzuFuL'),  -- form row #5
  ('shujaa-mall', 'Shujaa Mall', 'Ground Floor', 'Nairobi', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/pkE25tZi6vArBs1g9'),  -- form row #6
  ('donholm', 'Donholm', 'Opposite Naivas Eastgate', 'Nairobi', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/HJK2CifrBZFDBNk88'),  -- form row #7
  ('gertrudes-donholm', 'Gertrude''s Donholm', 'Gertrude''s Donholm', 'Nairobi', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/6UdgkuZpg59T9Hjq8'),  -- form row #8
  ('ruaka', 'Ruaka', 'Opposite Cleanshelf supermarket', 'Ruaka', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://share.google/YahZxOokugzmQs4rJ'),  -- form row #9
  ('gertrudes-muthaiga', 'Gertrude''s Muthaiga', 'Gertrude''s Muthaiga', 'Nairobi', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/LiZL4Th6Q88uVppZ8'),  -- form row #10
  ('gertrudes-tmall', 'Gertrude''s Tmall', 'Gertrude''s Tmall', 'Nairobi', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/TRyaeRoKRoaePL2Y6'),  -- form row #11
  ('nyeri-mall', 'Nyeri Mall', 'Ground Floor next to Naivas Supermarket', 'Nyeri', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/UFTqJcEgmpQJzeYV7'),  -- form row #12
  ('nanyuki', 'Nanyuki', 'Opposite Nyakio house', 'Nanyuki', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://share.google/BgPD58cHJPnDygbtp'),  -- form row #13
  ('kisii-gusii-plaza', 'Kisii Gusii Plaza', 'Ground floor', 'Kisii', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/QNaTQg7a5cZxKQG98'),  -- form row #14
  ('busia-tanaka', 'Busia Tanaka', 'Within Tanaka Nursing Home', 'Busia', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/o7SFRgw5eYbFkUK99'),  -- form row #15
  ('kisumu', 'Kisumu', 'Maxcure Hospital', 'Kisumu', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/mV4YmW1v2CgXZmWE7'),  -- form row #16
  ('nakuru', 'Nakuru', 'Opposite Polo Centre', 'Nakuru', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/3xLCtGzfyHWW9R3M7'),  -- form row #17
  ('kisii-ram', 'Kisii RAM', 'Within RAM hospital', 'Kisii', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/vs4N4ZbmYAwtqvoD7'),  -- form row #18
  ('kisii-hema', 'Kisii HEMA', 'Within HEMA hospital', 'Kisii', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/1u6At2u7ZSKziYQn7'),  -- form row #19
  ('migori', 'Migori', 'NCBA bank building, 1st Floor', 'Migori', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/JCfFfRqc14MwyH89A'),  -- form row #20
  ('bristol-park-utawala', 'Bristol Park Utawala', 'Within Bristol Park Utawala', 'Nairobi', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/HbyJyVGLqxRFahT57'),  -- form row #21
  ('bristol-park-kitengela', 'Bristol Park Kitengela', 'Within Bristol Park Kitengela', 'Kitengela', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://share.google/efeA182XOQ3naSjyb'),  -- form row #22
  ('bristol-park-fedha', 'Bristol Park Fedha', 'Within Bristol Park Fedha', 'Nairobi', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/cUvGCpHnm6Hn5zV2A'),  -- form row #23
  ('busia-town', 'Busia Town', 'Kimwei Plaza Opposite Shivling Supermarket', 'Busia', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/Sf6GvoXXGH2YriGe9'),  -- form row #24
  ('rongo', 'Rongo', 'Shule View opposite Rongo Primary School', 'Rongo', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/fGdaScZ4WJMiqyt26'),  -- form row #25
  ('greenhouse-mall', 'Greenhouse Mall', 'Next to Tiya Green Grocery', 'Nairobi', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/bEvQNtgbSBxsCtBS7'),  -- form row #26
  ('karen', 'Karen', 'Next to Total Energies 323 Dagoretti road', 'Nairobi', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, null),  -- form row: unnumbered; Maps link duplicates Donholm, omitted
  ('homabay', 'Homabay', 'Opposite Oasis Doctors Plaza', 'Homa Bay', '+254 700 897 007', '{"mon":["09:00","18:00"],"tue":["09:00","18:00"],"wed":["09:00","18:00"],"thu":["09:00","18:00"],"fri":["09:00","18:00"],"sat":["09:00","18:00"],"sun":null}'::jsonb, 'https://maps.app.goo.gl/UvB9WrUXFHU4kY9r7')   -- form row #27
on conflict (slug) do update set
  name     = excluded.name,
  address  = excluded.address,
  town     = excluded.town,
  phone    = excluded.phone,
  hours    = excluded.hours,
  maps_url = excluded.maps_url;
