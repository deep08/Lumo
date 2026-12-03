-- Read-only reports for the testing cohort.
-- Run individual statements in the Supabase SQL editor.
-- Every report uses product_events_report, which omits analytics_exclusions.
--
-- Engagement: a device's first message_sent.
-- Activation: a device's first meal_recommendation_displayed.
-- Returning: session_started on two or more Asia/Kolkata calendar days.
-- Client and server ai_response_failed rows are complementary. Count them separately.
-- ai_response_received.duration_ms is the wait on the device, including upload, and has no response text.
--
-- Identify a device before excluding it. This reads the base table, so internal devices are still visible.
-- select token_hash, min(received_at) as first_seen, max(received_at) as last_seen, count(*) as events
-- from public.product_events
-- group by token_hash
-- order by last_seen desc;
--
-- insert into public.analytics_exclusions (token_hash, note)
-- values ('<token_hash from product_events>', 'internal');

-- Unique devices and daily active devices
select count(distinct token_hash) as unique_devices
from public.product_events_report;

select
    (received_at at time zone 'Asia/Kolkata')::date as day,
    count(distinct token_hash) as active_devices
from public.product_events_report
group by 1
order by 1;

-- Activation funnel
with report as (
    select * from public.product_events_report
),
visitors as (
    select distinct token_hash
    from report
    where event_name = 'session_started'
),
engaged as (
    select distinct token_hash
    from report
    where event_name = 'message_sent'
),
activated as (
    select distinct token_hash
    from report
    where event_name = 'meal_recommendation_displayed'
)
select
    (select count(*) from visitors) as visitors,
    (select count(*) from engaged) as engaged,
    (select count(*) from activated) as activated,
    (select count(*) from engaged e where exists (
        select 1 from activated a where a.token_hash = e.token_hash
    )) as engaged_and_activated;

-- Shortcut usage
select
    properties->>'shortcut' as shortcut,
    count(*) as selections,
    count(distinct token_hash) as devices
from public.product_events_report
where event_name = 'shortcut_selected'
group by 1
order by selections desc, shortcut;

-- Text versus photo submissions
select
    case when properties->>'has_photo' = 'true' then 'photo' else 'text' end as submission,
    properties->>'input' as input,
    count(*) as messages,
    count(distinct token_hash) as devices
from public.product_events_report
where event_name = 'message_sent'
group by 1, 2
order by 1, 2;

select
    (select count(*) from public.product_events_report where event_name = 'photo_attached') as photos_attached,
    (select count(*) from public.product_events_report
        where event_name = 'message_sent' and properties->>'has_photo' = 'true') as photo_messages_sent;

-- Recommendation engagement
with shown as (
    select distinct token_hash
    from public.product_events_report
    where event_name = 'meal_recommendation_displayed'
)
select
    (select count(*) from shown) as devices_shown_recommendation,
    (select count(distinct token_hash) from public.product_events_report
        where event_name = 'recipe_opened' and token_hash in (select token_hash from shown)) as opened_recipe,
    (select count(distinct token_hash) from public.product_events_report
        where event_name = 'change_meal_clicked' and token_hash in (select token_hash from shown)) as changed_meal,
    (select count(distinct token_hash) from public.product_events_report
        where event_name = 'share_clicked' and token_hash in (select token_hash from shown)) as shared;

-- Recipe and share engagement
select
    event_name,
    properties->>'meal_type' as meal_type,
    count(*) as events,
    count(distinct token_hash) as devices,
    count(distinct session_id) as sessions
from public.product_events_report
where event_name in (
    'meal_recommendation_displayed',
    'recipe_opened',
    'share_clicked',
    'change_meal_clicked'
)
group by 1, 2
order by 1, 2;

-- AI response latency
select
    properties->>'has_photo' as has_photo,
    properties->>'has_recommendation' as has_recommendation,
    count(*) as responses,
    round(avg((properties->>'duration_ms')::numeric)) as avg_ms,
    round((percentile_cont(0.5) within group (order by (properties->>'duration_ms')::numeric))::numeric) as p50_ms,
    round((percentile_cont(0.95) within group (order by (properties->>'duration_ms')::numeric))::numeric) as p95_ms
from public.product_events_report
where event_name = 'ai_response_received'
  and properties->>'duration_ms' ~ '^[0-9]+$'
group by 1, 2
order by 1, 2;

-- Returning devices, measured on distinct Asia/Kolkata calendar days
select count(*) as returning_devices
from (
    select token_hash
    from public.product_events_report
    where event_name = 'session_started'
    group by token_hash
    having count(distinct (received_at at time zone 'Asia/Kolkata')::date) >= 2
) returning_devices;

select
    (received_at at time zone 'Asia/Kolkata')::date as day,
    count(distinct token_hash) as devices_with_a_session
from public.product_events_report
where event_name = 'session_started'
group by 1
order by 1;

-- Technical failures
select
    coalesce(properties->>'source', 'unknown') as source,
    coalesce(properties->>'reason', 'unknown') as reason,
    platform,
    count(*) as failures,
    count(distinct token_hash) as devices
from public.product_events_report
where event_name = 'ai_response_failed'
group by 1, 2, 3
order by failures desc, source, reason, platform;
