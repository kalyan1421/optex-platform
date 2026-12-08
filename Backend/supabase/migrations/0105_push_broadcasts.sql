-- 0105_push_broadcasts.sql
--
-- SPEC-12 E (messaging): push broadcast from the admin panel.
--
-- Marketing sends a title, body and optional in-app link to every app user, or
-- to the customers of one branch (anyone with an order fulfilled by, or an
-- appointment at, that branch). Devices that muted the `offer` category are
-- skipped, as are disabled tokens and deactivated or deleted customers.
--
-- `notification_broadcasts` is the history and the rate limit: at most one
-- broadcast per 10 minutes, across every API replica. The claim is a function
-- with a transaction-scoped advisory lock (same reasoning as 0021/0042: a
-- check-then-insert from two requests would both pass, and session locks are
-- unsafe over PostgREST's pool).
--
-- Delivery outcomes also go to `notification_log` as channel `push` in a
-- terminal status (`sent` or `abandoned`), so the retry sweep never claims
-- them (see 0044).
--
-- Permission `notifications.broadcast`: Super Admin and Marketing.
-- RLS enabled with no policies; functions are service-role only. Re-runnable.

create table if not exists public.notification_broadcasts (
  id                 uuid primary key default gen_random_uuid(),
  title              text not null check (char_length(title) between 1 and 100),
  body               text not null check (char_length(body) between 1 and 240),
  link               text check (link is null or (link like '/%' and char_length(link) <= 200)),
  audience           text not null check (audience in ('all', 'branch')),
  branch_id          uuid references public.branches (id) on delete set null,
  status             text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  devices_attempted  integer not null default 0,
  devices_delivered  integer not null default 0,
  error              text,
  created_by         uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  finished_at        timestamptz
);

create index if not exists notification_broadcasts_created
  on public.notification_broadcasts (created_at desc);

alter table public.notification_broadcasts enable row level security;

comment on table public.notification_broadcasts is
  'SPEC-12 E: admin push broadcasts (history + 1 per 10 min rate limit via claim_notification_broadcast). Service role only.';

-- Claims the broadcast slot and records the broadcast in one step.
-- Returns (id, null) when claimed, or (null, next_allowed_at) when a broadcast
-- was sent less than p_min_interval_seconds ago.
create or replace function public.claim_notification_broadcast(
  p_title text,
  p_body text,
  p_link text,
  p_audience text,
  p_branch_id uuid,
  p_created_by uuid,
  p_min_interval_seconds integer default 600
)
returns table (id uuid, next_allowed_at timestamptz)
language plpgsql
set search_path = public
as $$
declare
  v_last timestamptz;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('notification_broadcast'));

  select max(b.created_at) into v_last from public.notification_broadcasts b;
  if v_last is not null and v_last > now() - make_interval(secs => p_min_interval_seconds) then
    return query select null::uuid, v_last + make_interval(secs => p_min_interval_seconds);
    return;
  end if;

  insert into public.notification_broadcasts (title, body, link, audience, branch_id, created_by)
  values (p_title, p_body, p_link, p_audience, p_branch_id, p_created_by)
  returning notification_broadcasts.id into v_id;

  return query select v_id, null::timestamptz;
end;
$$;

-- One keyset page of the devices a broadcast goes to. p_branch_id null = all.
create or replace function public.broadcast_device_page(
  p_category text,
  p_branch_id uuid,
  p_after uuid,
  p_limit integer
)
returns table (id uuid, token text)
language sql
stable
set search_path = public
as $$
  select d.id, d.token
  from public.device_tokens d
  join public.customers c on c.id = d.customer_id
  where d.disabled_at is null
    and c.deactivated_at is null
    and c.deleted_at is null
    and not (d.muted_categories @> array[p_category])
    and (p_after is null or d.id > p_after)
    and (
      p_branch_id is null
      or exists (select 1 from public.orders o
                 where o.customer_id = c.id and o.branch_id = p_branch_id)
      or exists (select 1 from public.appointments a
                 where a.customer_id = c.id and a.branch_id = p_branch_id)
    )
  order by d.id
  limit greatest(1, least(p_limit, 1000));
$$;

revoke execute on function public.claim_notification_broadcast(text, text, text, text, uuid, uuid, integer) from public;
revoke execute on function public.claim_notification_broadcast(text, text, text, text, uuid, uuid, integer) from anon;
revoke execute on function public.claim_notification_broadcast(text, text, text, text, uuid, uuid, integer) from authenticated;
grant  execute on function public.claim_notification_broadcast(text, text, text, text, uuid, uuid, integer) to service_role;

revoke execute on function public.broadcast_device_page(text, uuid, uuid, integer) from public;
revoke execute on function public.broadcast_device_page(text, uuid, uuid, integer) from anon;
revoke execute on function public.broadcast_device_page(text, uuid, uuid, integer) from authenticated;
grant  execute on function public.broadcast_device_page(text, uuid, uuid, integer) to service_role;

insert into public.permissions (id, description) values
  ('notifications.broadcast', 'Send a push notification to all app users or the customers of a branch.')
on conflict (id) do nothing;

insert into public.role_permissions (role_id, permission_id) values
  ('super_admin', 'notifications.broadcast'),
  ('marketing',   'notifications.broadcast')
on conflict do nothing;
