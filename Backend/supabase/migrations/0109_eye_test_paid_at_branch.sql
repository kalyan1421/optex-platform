-- 0109 — The eye test is paid at the branch (owner decision, 2026-12-10).
--
-- The booking SMS seeded in 0104 ended "We look forward to seeing you." and
-- said nothing about payment. It now tells the customer the eye test is paid
-- at the branch. Only the untouched seed row changes: a text an admin has
-- already edited in /notifications/templates is left as it is.
--
-- Re-runnable: once the text is updated the WHERE clause matches nothing.

update public.notification_templates
   set body = $t$Your Optex Opticians appointment is booked for {{date}} at {{time}}. The eye test is paid at the branch.$t$,
       updated_at = now()
 where key = 'appointment.booked'
   and channel = 'sms'
   and updated_by is null
   and body = $t$Your Optex Opticians appointment is booked for {{date}} at {{time}}. We look forward to seeing you.$t$;
