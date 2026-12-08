-- ─────────────────────────────────────────────────────────────────────────────
-- 0102 — Testimonials and the WhatsApp support number (SPEC-12 D).
--
-- testimonials: customer quotes for the storefront home page, edited by staff
-- holding `content.write` (Super Admin, Marketing; 0088) through
-- `/api/admin/testimonials`. The public read is `GET /api/testimonials`
-- (active rows only, by sort_order). The storefront hides the section when no
-- row is active, so this migration seeds nothing: every quote must be a real
-- customer's, published with their permission.
--
-- RLS on, zero policies (the 0025 pattern): only the service-role API reads or
-- writes. Public reads go through the API.
--
-- app_settings 'support.whatsapp_number': the click-to-chat number, digits
-- only in international form (e.g. "254712345678"), or "" when unset (a JSON
-- string, because PostgREST writes a JSON null as SQL NULL and the column is
-- NOT NULL).
-- The storefront and the app show the WhatsApp button only when it is set.
-- Public read: `GET /api/support/contact` -> { whatsappNumber }. Edited by
-- `content.write` through `PUT /api/admin/support/contact`.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.testimonials (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  location    text check (location is null or char_length(location) <= 80),
  quote       text not null check (char_length(btrim(quote)) between 1 and 600),
  rating      smallint not null default 5 check (rating between 1 and 5),
  photo_url   text check (photo_url is null or char_length(photo_url) <= 500),
  active      boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users (id) on delete set null
);

create index if not exists testimonials_active_sort_idx
  on public.testimonials (sort_order, created_at)
  where active;

alter table public.testimonials enable row level security;

comment on table public.testimonials is
  'Customer testimonials for the storefront home (SPEC-12 D). Edited via the API with content.write; public read via GET /api/testimonials (active only).';

insert into public.app_settings (key, value, description) values
  ('support.whatsapp_number', '""'::jsonb,
   'WhatsApp click-to-chat number, digits only in international form (e.g. 254712345678). Empty = the WhatsApp button is hidden.')
on conflict (key) do nothing;
