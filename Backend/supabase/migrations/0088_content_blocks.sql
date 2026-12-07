-- 0088_content_blocks.sql
--
-- Wave 4 (storefront follow-ups): editable policy text (a light CMS).
--
-- Staff can replace the body of the Returns, Warranty and Delivery pages and
-- add extra FAQ entries without a deploy. One row per page, keyed by a fixed
-- key; the text is Markdown, rendered on the storefront by a small renderer
-- that escapes all HTML first (no raw HTML is ever emitted).
--
-- When a row is absent (or its markdown is blank) the storefront shows the
-- copy hard-coded in the page, so this migration seeds nothing.
--
-- Writes go through the API (`PUT /api/admin/content-blocks/:key`), which
-- records every change in `audit_log` (before/after). Permission
-- `content.write`: Super Admin and Marketing.
--
-- RLS: anyone may read (the text is public by definition); no write policy,
-- so only the service-role API can write.

create table if not exists public.content_blocks (
  key         text primary key
              check (key in ('returns', 'warranty', 'delivery_notes', 'faq_extra')),
  markdown    text not null default '' check (char_length(markdown) <= 20000),
  updated_by  uuid references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now()
);

alter table public.content_blocks enable row level security;

drop policy if exists "public reads content blocks" on public.content_blocks;
create policy "public reads content blocks"
  on public.content_blocks for select
  to anon, authenticated
  using (true);

comment on table public.content_blocks is
  'Editable storefront policy text (Markdown). Keys: returns, warranty, delivery_notes, faq_extra. Absent row = the page''s built-in copy.';

insert into public.permissions (id, description) values
  ('content.write', 'Edit storefront policy text: Returns, Warranty, Delivery notes, extra FAQ entries.')
on conflict (id) do nothing;

insert into public.role_permissions (role_id, permission_id) values
  ('super_admin', 'content.write'),
  ('marketing',   'content.write')
on conflict do nothing;
