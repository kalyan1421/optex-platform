-- 0077: branch go-live data (owner decisions, 2026-12-07)
--
-- 1. Coordinates for the client's branches, taken from the Google Maps share
--    links in the client input form (the !3d/!4d place coordinates). Four
--    branches only have google.com/search share links with no coordinates
--    (highridge, ruaka, nanyuki, bristol-park-kitengela): they stay list-only
--    on the map until coordinates are added in admin. Karen shares Donholm's
--    link and pin, as the owner asked.
-- 2. Opening hours: Sunday 10:00-16:00 added to every client branch (the form
--    gave one range with no days; owner: "normal as other stores").
--    Mon-Sat keep the form's ranges. Editable later in admin.
-- 3. The three dev-seed placeholder branches (nairobi-cbd, westlands,
--    mombasa-road) are deactivated. Any in-stock units they hold are moved to
--    the head office (krishna-park) through transfer_out/transfer_in ledger
--    rows, so stock stays sellable and traceable. Nothing is deleted.
-- Idempotent: re-running changes nothing further.

-- 1. Coordinates
update branches b
set    lat = c.lat, lng = c.lng
from (values
    ('krishna-park', -1.260674, 36.82046),
    ('kcb-kencom', -1.285658, 36.825357),
    ('mountain-mall', -1.23279, 36.87384),
    ('juja-city-mall', -1.117855, 37.00894),
    ('shujaa-mall', -1.270942, 36.912811),
    ('donholm', -1.312308, 36.6988),
    ('gertrudes-donholm', -1.295081, 36.887761),
    ('gertrudes-muthaiga', -1.256042, 36.831725),
    ('gertrudes-tmall', -1.312237, 36.817009),
    ('nyeri-mall', -0.424187, 36.952844),
    ('kisii-gusii-plaza', -0.67583, 34.771098),
    ('busia-tanaka', 0.452638, 34.124733),
    ('kisumu', -0.107511, 34.769761),
    ('nakuru', -0.286308, 36.065793),
    ('kisii-ram', -0.676401, 34.773938),
    ('kisii-hema', -0.675005, 34.770115),
    ('migori', -1.068813, 34.470063),
    ('bristol-park-utawala', -1.280115, 36.965909),
    ('bristol-park-fedha', -1.313267, 36.896492),
    ('busia-town', 0.464506, 34.102939),
    ('rongo', -0.160085, 34.828481),
    ('greenhouse-mall', -1.300497, 36.781778),
    ('homabay', -0.531863, 34.458172),
    ('karen', -1.312308, 36.6988)
) as c(slug, lat, lng)
where  b.slug = c.slug
  and  (b.lat is null or b.lng is null);

update branches
set    maps_url = (select maps_url from branches where slug = 'donholm')
where  slug = 'karen' and maps_url is null;

-- 2. Sunday hours for the client branches
update branches
set    hours = coalesce(hours, '{}'::jsonb) || '{"sun": ["10:00", "16:00"]}'::jsonb
where  slug not in ('nairobi-cbd', 'westlands', 'mombasa-road')
  and  (hours is null or hours->'sun' is null or hours->'sun' = 'null'::jsonb);

-- 3. Retire the seed placeholders, moving their stock to head office
do $$
declare
  v_hq   uuid;
  v_seed uuid[];
  v_s    record;
begin
  select id into v_hq from branches where slug = 'krishna-park';
  select array_agg(id) into v_seed
  from   branches where slug in ('nairobi-cbd', 'westlands', 'mombasa-road');

  if v_hq is null or v_seed is null then
    raise notice '0077: head office or seed branches missing -- retire step skipped';
    return;
  end if;

  update branches set is_active = true where id = v_hq;

  for v_s in
    select id, product_id, current_branch_id
    from   product_serials
    where  status = 'in_stock' and current_branch_id = any (v_seed)
  loop
    insert into stock_ledger (serial_id, product_id, movement_type, from_branch_id, to_branch_id, reference_type, reference_id)
    values (v_s.id, v_s.product_id, 'transfer_out', v_s.current_branch_id, v_hq, 'branch_retired', null),
           (v_s.id, v_s.product_id, 'transfer_in',  v_s.current_branch_id, v_hq, 'branch_retired', null);
    update product_serials set current_branch_id = v_hq where id = v_s.id;
  end loop;

  -- Rebuild the inventory cache for the affected branches from the serials.
  insert into inventory (product_id, branch_id, stock)
  select product_id, v_hq, count(*)
  from   product_serials
  where  status = 'in_stock' and current_branch_id = v_hq
  group  by product_id
  on conflict (product_id, branch_id)
    do update set stock = excluded.stock, updated_at = now();

  update inventory set stock = 0, updated_at = now()
  where  branch_id = any (v_seed) and stock <> 0;

  update branches set is_active = false where id = any (v_seed);
end
$$;
