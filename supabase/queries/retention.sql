-- Retention / engagement queries for the shared Supabase project.
-- Run these in the Supabase SQL editor. They only cover signed-in users:
-- no-account/local-only users never write to `chats`.
--
-- `chats.created_at` is when a conversation started; `updated_at` is the last
-- activity. Week buckets start on Monday (date_trunc('week')).

-- 1. Weekly active users, split into new vs returning -----------------------
with activity as (
  select user_id, date_trunc('week', coalesce(updated_at, created_at)) as week
  from public.chats
  group by 1, 2
)
select
  week,
  count(*) as active_users,
  count(*) filter (
    where not exists (
      select 1 from activity prev
      where prev.user_id = a.user_id and prev.week < a.week
    )
  ) as new_users,
  count(*) filter (
    where exists (
      select 1 from activity prev
      where prev.user_id = a.user_id and prev.week < a.week
    )
  ) as returning_users
from activity a
group by week
order by week desc;

-- 2. How many users are recurring? ------------------------------------------
select
  count(*) as users,
  count(*) filter (where weeks >= 2) as recurring_users,
  round(100.0 * count(*) filter (where weeks >= 2) / greatest(count(*), 1), 1) as recurring_pct
from (
  select user_id, count(distinct date_trunc('week', created_at)) as weeks
  from public.chats
  group by 1
) s;

-- 3. Weekly cohort retention (week 0..8) ------------------------------------
with first_seen as (
  select user_id, date_trunc('week', min(created_at)) as cohort
  from public.chats
  group by user_id
),
activity as (
  select distinct user_id, date_trunc('week', coalesce(updated_at, created_at)) as week
  from public.chats
),
cohort_activity as (
  select
    f.cohort,
    ((extract(epoch from (a.week - f.cohort)) / 604800)::int) as week_number,
    count(distinct a.user_id) as users
  from first_seen f
  join activity a on a.user_id = f.user_id and a.week >= f.cohort
  group by 1, 2
),
cohort_size as (
  select cohort, count(*) as users from first_seen group by cohort
)
select
  ca.cohort,
  cs.users as cohort_users,
  ca.week_number,
  ca.users as active_users,
  round(100.0 * ca.users / cs.users, 1) as retention_pct
from cohort_activity ca
join cohort_size cs using (cohort)
where ca.week_number <= 8
order by ca.cohort desc, ca.week_number;

-- 4. Engagement per user (chats and messages) -------------------------------
-- `messages` is jsonb, so its array length is the message count.
select
  user_id,
  count(*) as chats,
  sum(jsonb_array_length(coalesce(messages, '[]'::jsonb))) as messages,
  min(created_at) as first_chat,
  max(updated_at) as last_seen
from public.chats
group by user_id
order by last_seen desc
limit 50;
