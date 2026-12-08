-- ─────────────────────────────────────────────────────────────────────────────
-- 0103 — Newsletter subscribers (SPEC-12 D).
--
-- Collect only: nothing sends newsletters yet (that needs a provider decision).
-- `POST /api/newsletter` adds or re-activates an address and always gives the
-- same answer, so it never reveals whether an address is already on the list.
-- `GET /api/newsletter/unsubscribe?token=` sets `unsubscribed_at`; the row is
-- kept so a later export does not mail someone who opted out.
--
-- Emails are stored lower-cased and trimmed by the API (the CHECK enforces it),
-- so the unique constraint on the column is case-insensitive in effect.
-- `unsubscribe_token` is 64 hex chars from two random UUIDs, unique, and never
-- leaves the API except inside the subscriber's own unsubscribe link.
--
-- RLS on, zero policies (the 0025 pattern). Staff read the list (and CSV
-- export) through `/api/admin/newsletter-subscribers` with the new permission
-- `newsletter.read`: Super Admin and Marketing.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.newsletter_subscribers (
  id                uuid primary key default gen_random_uuid(),
  email             text not null unique
                    check (char_length(email) between 3 and 254 and email = lower(btrim(email))),
  source            text not null default 'web_footer'
                    check (source in ('web_footer', 'mobile_app', 'other')),
  consent_at        timestamptz not null default now(),
  unsubscribed_at   timestamptz,
  unsubscribe_token text not null unique
                    default (replace(gen_random_uuid()::text, '-', '')
                             || replace(gen_random_uuid()::text, '-', '')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists newsletter_subscribers_created_idx
  on public.newsletter_subscribers (created_at desc);

alter table public.newsletter_subscribers enable row level security;

comment on table public.newsletter_subscribers is
  'Newsletter sign-ups (SPEC-12 D). Collect only; unsubscribed rows are kept with unsubscribed_at set. Read via the API with newsletter.read.';

insert into public.permissions (id, description) values
  ('newsletter.read', 'View and export the newsletter subscriber list.')
on conflict (id) do nothing;

insert into public.role_permissions (role_id, permission_id) values
  ('super_admin', 'newsletter.read'),
  ('marketing',   'newsletter.read')
on conflict do nothing;
