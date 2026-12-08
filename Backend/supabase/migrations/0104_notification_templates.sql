-- 0104_notification_templates.sql
--
-- SPEC-12 E (messaging): editable notification text.
--
-- One row per (key, channel). `key` names the event (order.confirmation,
-- appointment.reminder, ...); `channel` is sms | email | push. `subject` is the
-- email subject or the push title (and the in-app feed title); it is null for
-- SMS. `body` is plain text for SMS and push, HTML for email.
--
-- Seeded with exactly the text the API used to hard-code, so applying this
-- migration changes no message. The API keeps the same text built in
-- (apps/api/src/modules/notifications/templates/template-registry.ts) and uses
-- it whenever a row is missing or the table cannot be read; a unit test keeps
-- this seed and that file in step.
--
-- Variables are written {{name}}. Which names a key may use is defined in the
-- API (it is what the calling code supplies), and the API refuses to save a
-- template that names any other, or an SMS longer than 459 characters
-- (3 segments). Email values are HTML-escaped when rendered.
--
-- The API caches the table for 60 s. Edits go through
-- PUT /api/admin/notification-templates/:key/:channel (audit-logged).
-- Permission `notifications.templates`: Super Admin and Marketing.
--
-- RLS enabled with no policies (0025 pattern): service role only.
-- Re-runnable: the seed never overwrites an edited row.

create table if not exists public.notification_templates (
  key         text not null check (key ~ '^[a-z][a-z0-9_.]*$' and char_length(key) <= 80),
  channel     text not null check (channel in ('sms', 'email', 'push')),
  subject     text check (subject is null or char_length(subject) <= 200),
  body        text not null check (char_length(body) between 1 and 20000),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users (id) on delete set null,
  primary key (key, channel),
  constraint notification_templates_sms_no_subject check (channel <> 'sms' or subject is null)
);

alter table public.notification_templates enable row level security;

comment on table public.notification_templates is
  'SPEC-12 E: editable SMS/email/push text per (key, channel). {{variable}} placeholders; allowed names and built-in fallback text live in the API. Service role only.';

insert into public.notification_templates (key, channel, subject, body) values
  ('order.placed', 'push', $t$Order {{order_number}} placed$t$, $t$We've received your order {{order_number}}. We'll update you as it's processed.$t$),
  ('order.confirmation', 'sms', null, $t$Optex: Order {{order_number}} • KES {{total}} received. We'll keep you posted. Asante!$t$),
  ('order.confirmation', 'email', $t$Optex order confirmation — {{order_number}}$t$, $t$<h2>Thank you for your order</h2>
<p>Order number: <strong>{{order_number}}</strong></p>
<table>
  <thead><tr><th>Item</th><th>Qty</th><th>Total</th></tr></thead>
  <tbody>{{items_rows}}</tbody>
</table>
<p>Subtotal: KES {{subtotal}}<br/>
   Discount: KES {{discount}}<br/>
   VAT (16%): KES {{vat}}<br/>
   Shipping: KES {{shipping}}<br/>
   <strong>Total: KES {{total}}</strong></p>$t$),
  ('order.status.received', 'push', $t$Payment received for order {{order_number}}$t$, $t$We've received payment for order {{order_number}} and it's queued for processing.$t$),
  ('order.status.processing', 'push', $t$Order {{order_number}} is being processed$t$, $t$Order {{order_number}} is now being prepared.$t$),
  ('order.status.dispatched', 'sms', null, $t$Optex: your order {{order_number}} has been dispatched.$t$),
  ('order.status.dispatched', 'email', $t$Optex order {{order_number}} dispatched$t$, $t$<p>Good news — your order {{order_number}} has been dispatched.</p>$t$),
  ('order.status.dispatched', 'push', $t$Order {{order_number}} has been dispatched$t$, $t$Order {{order_number}} is on its way to you.$t$),
  ('order.status.delivered', 'sms', null, $t$Optex: your order {{order_number}} has been delivered.$t$),
  ('order.status.delivered', 'email', $t$Optex order {{order_number}} delivered$t$, $t$<p>Good news — your order {{order_number}} has been delivered.</p>$t$),
  ('order.status.delivered', 'push', $t$Order {{order_number}} delivered$t$, $t$Order {{order_number}} has been delivered. Enjoy!$t$),
  ('order.cancellation.approved', 'sms', null, $t$Optex: Order {{order_number}} has been cancelled as you requested.$t$),
  ('order.cancellation.approved', 'email', $t$Your Optex order {{order_number}} has been cancelled$t$, $t$<p>Order {{order_number}} has been cancelled as you requested.</p>$t$),
  ('order.cancellation.approved', 'push', $t$Your Optex order {{order_number}} has been cancelled$t$, $t$Order {{order_number}} has been cancelled as you requested.$t$),
  ('order.cancellation.direct', 'sms', null, $t$Optex: Order {{order_number}} has been cancelled.{{reason}} Please call your branch if you have any questions.$t$),
  ('order.cancellation.direct', 'email', $t$Your Optex order {{order_number}} has been cancelled$t$, $t$<p>Order {{order_number}} has been cancelled.{{reason}} Please call your branch if you have any questions.</p>$t$),
  ('order.cancellation.direct', 'push', $t$Your Optex order {{order_number}} has been cancelled$t$, $t$Order {{order_number}} has been cancelled.{{reason}} Please call your branch if you have any questions.$t$),
  ('order.cancellation.declined', 'sms', null, $t$Optex: We could not cancel order {{order_number}}.{{reason}} Please call your branch if you would like to discuss it.$t$),
  ('order.cancellation.declined', 'email', $t$About your cancellation request — {{order_number}}$t$, $t$<p>We could not cancel order {{order_number}}.{{reason}} Please call your branch if you would like to discuss it.</p>$t$),
  ('order.cancellation.declined', 'push', $t$About your cancellation request — {{order_number}}$t$, $t$We could not cancel order {{order_number}}.{{reason}} Please call your branch if you would like to discuss it.$t$),
  ('order.expired', 'push', $t$Order {{order_number}} cancelled$t$, $t$We didn't receive payment for order {{order_number}} within {{ttl_minutes}} minutes, so it has been cancelled and the items released. You can place it again any time.$t$),
  ('payment.received', 'sms', null, $t$Optex: payment received for Order {{order_number}} • KES {{total}} via {{provider}}. Ref {{reference}}. Your order is being processed. Asante!$t$),
  ('payment.received', 'email', $t$Optex payment received — {{order_number}}$t$, $t$<h2>Payment received</h2><p>Order {{order_number}} • KES {{total}}</p><p>Method: {{provider}}<br/>Reference: <strong>{{reference}}</strong></p><p>Your order is now being processed.</p>$t$),
  ('appointment.booked', 'sms', null, $t$Your Optex Opticians appointment is booked for {{date}} at {{time}}. We look forward to seeing you.$t$),
  ('appointment.booked', 'push', $t$Appointment booked$t$, $t$Your appointment is booked for {{date}} at {{time}}.$t$),
  ('appointment.cancelled', 'push', $t$Appointment cancelled$t$, $t$Your appointment has been cancelled.$t$),
  ('appointment.rescheduled', 'push', $t$Appointment rescheduled$t$, $t$Your appointment has been moved to {{date}} at {{time}}.$t$),
  ('appointment.status.confirmed', 'push', $t$Appointment confirmed$t$, $t$Your appointment has been confirmed.$t$),
  ('appointment.status.rescheduled', 'push', $t$Appointment rescheduled$t$, $t$Your appointment time has changed — check the new date and time.$t$),
  ('appointment.status.cancelled', 'push', $t$Appointment cancelled$t$, $t$Your appointment has been cancelled by the branch.$t$),
  ('appointment.status.no_show', 'push', $t$We missed you$t$, $t$You were marked as not attending your appointment. Book a new time whenever suits you.$t$),
  ('appointment.status.completed', 'push', $t$Appointment completed$t$, $t$Your appointment has been marked complete. Thanks for visiting Optex.$t$),
  ('appointment.reminder', 'sms', null, $t${{greeting}}reminder: your Optex Opticians appointment is {{lead}} ({{when}} EAT). Reply or call us to reschedule. Asante!$t$),
  ('appointment.reminder', 'push', $t$Appointment reminder$t$, $t$Your appointment is {{lead}} ({{when}} EAT).$t$),
  ('offer.new', 'push', $t${{headline}}$t$, $t${{headline}} — check it out.$t$)
on conflict (key, channel) do nothing;

insert into public.permissions (id, description) values
  ('notifications.templates', 'Edit the text of customer SMS, email and push notifications.')
on conflict (id) do nothing;

insert into public.role_permissions (role_id, permission_id) values
  ('super_admin', 'notifications.templates'),
  ('marketing',   'notifications.templates')
on conflict do nothing;
