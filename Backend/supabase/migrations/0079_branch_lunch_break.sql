-- 0079: 13:00-14:00 lunch break at every branch (owner, 2026-12-07; matches
-- the August scheduling decision). The 0076 branch import never set breaks,
-- so appointments ran straight through the day.
--
-- Only branches with no breaks configured are touched, and only on the days
-- they open (hours.<day> not null); a branch whose breaks were already set in
-- Admin -> Appointment slot settings keeps them. Re-running changes nothing.
update branches b
set    breaks = (
         select coalesce(jsonb_object_agg(d.key, '["13:00","14:00"]'::jsonb), '{}'::jsonb)
         from   jsonb_each(b.hours) d
         where  d.value is not null and d.value <> 'null'::jsonb
       )
where  b.hours is not null
  and  (b.breaks is null or b.breaks = '{}'::jsonb);
