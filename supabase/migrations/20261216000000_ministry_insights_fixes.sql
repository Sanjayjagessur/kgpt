-- Ministry dashboard fixes from the final review.
-- 1. Small groups can no longer be worked out by subtracting the shown rows from the total:
--    extra rows are hidden until the hidden total is 0 or at least 5; a national total of
--    1-4 active students is hidden too.
-- 2. hourOfDay: students active in each hour of the day, each student counted once.
-- 3. Archived classes no longer place a student at a school.
-- 4. Indexes for the time filters the dashboard runs on every load.

create index if not exists chat_messages_created_at_idx on public.chat_messages (created_at);
create index if not exists study_days_day_idx on public.study_days (day);
create index if not exists topic_mastery_updated_at_idx on public.topic_mastery (updated_at);

create or replace function public.ministry_insights(p_days int)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz constant text := 'Indian/Mauritius';
  v_to date := (now() at time zone 'Indian/Mauritius')::date;
  v_from date;
  v_start timestamptz;
  v_month date := date_trunc('month', now() at time zone 'Indian/Mauritius')::date;
  v_month_start timestamptz;
  v_last_month_start timestamptz;
  v_result jsonb;
begin
  if not public.has_role('ministry_admin') then
    raise exception 'not_allowed';
  end if;
  if p_days is null or p_days not in (7, 30, 90) then
    raise exception 'invalid_period';
  end if;
  v_from := v_to - (p_days - 1);
  v_start := v_from::timestamp at time zone v_tz;
  v_month_start := v_month::timestamp at time zone v_tz;
  v_last_month_start := (v_month - interval '1 month')::date::timestamp at time zone v_tz;

  with
  students as (
    select id, school_id, school_status from public.profiles where role = 'student'
  ),
  -- Timed activity in the window: student questions to the tutor and lesson openings.
  events as (
    select m.user_id, m.created_at as at
    from public.chat_messages m join students s on s.id = m.user_id
    where m.role = 'user' and m.created_at >= v_start
    union all
    select v.user_id, v.viewed_at
    from public.lesson_views v join students s on s.id = v.user_id
    where v.viewed_at >= v_start
  ),
  active_ids as (
    select d.user_id from public.study_days d where d.day >= v_from and d.seconds > 0
    union
    select e.user_id from events e
  ),
  active as (
    select s.* from students s join active_ids a on a.user_id = s.id
  ),
  -- A student's school: the one they chose, else the school of their first class.
  student_school as (
    select
      a.id,
      case
        when a.school_status = 'listed' then a.school_id
        else (
          select c.school_id
          from public.class_members cm join public.classes c on c.id = cm.class_id
          where cm.student_id = a.id and c.archived_at is null
          order by cm.joined_at
          limit 1
        )
      end as school_id,
      a.school_status
    from active a
  ),
  school_counts as (
    select school_id, count(*) as n from student_school where school_id is not null group by school_id
  ),
  group_counts as (
    select
      case when school_status in ('not_listed', 'no_school') then school_status else 'not_given' end as grp,
      count(*) as n
    from student_school
    where school_id is null
    group by 1
  ),
  teacher_counts as (
    select school_id, count(*) as n from public.profiles
    where role = 'teacher' and school_id is not null group by school_id
  ),
  class_counts as (
    select school_id, count(*) as n from public.classes where archived_at is null group by school_id
  ),
  raw_rows as (
    select
      'school' as grp, sc.id, sc.name, sc.zone,
      coalesce(k.n, 0) as n,
      coalesce(t.n, 0) as teachers,
      coalesce(cl.n, 0) as classes,
      0 as group_order
    from public.schools sc
    left join school_counts k on k.school_id = sc.id
    left join teacher_counts t on t.school_id = sc.id
    left join class_counts cl on cl.school_id = sc.id
    union all
    select
      g.grp, null, null, null,
      coalesce(gc.n, 0),
      0, 0,
      g.ord
    from (values ('not_listed', 1), ('no_school', 2), ('not_given', 3)) as g(grp, ord)
    left join group_counts gc on gc.grp = g.grp
  ),
  -- The rows split active students exactly, so hiding only the 1-4 rows would let anyone
  -- subtract the shown rows from the total. Going up from the smallest non-zero row, hide
  -- each row of 1-4 and keep hiding the next one while the hidden total is still 1-4.
  ranked_rows as (
    select r.*,
      coalesce(sum(r.n) over (
        order by r.n, r.group_order, r.name, r.id rows between unbounded preceding and 1 preceding
      ), 0) as n_before
    from raw_rows r
    where r.n > 0
  ),
  school_rows as (
    select r.grp, r.id, r.name, r.zone,
      case
        when r.n = 0 then 0
        when r.n between 1 and 4 or rk.n_before between 1 and 4 then null
        else r.n
      end as students,
      r.teachers, r.classes, r.group_order
    from raw_rows r
    left join ranked_rows rk on rk.grp = r.grp and rk.id is not distinct from r.id
  ),
  cells as (
    select d as dow, h as hr from generate_series(1, 7) d cross join generate_series(0, 23) h
  ),
  hour_counts as (
    select
      extract(isodow from e.at at time zone v_tz)::int as dow,
      extract(hour from e.at at time zone v_tz)::int as hr,
      count(distinct e.user_id) as n
    from events e
    group by 1, 2
  ),
  hour_of_day as (
    select extract(hour from e.at at time zone v_tz)::int as hr, count(distinct e.user_id) as n
    from events e
    group by 1
  ),
  unit_events as (
    select m.unit_id, m.user_id, 1 as reply, 0 as lesson_view
    from public.chat_messages m join students s on s.id = m.user_id
    where m.role = 'assistant' and m.unit_id is not null and m.created_at >= v_start
    union all
    select l.unit_id, v.user_id, 0, 1
    from public.lesson_views v
    join students s on s.id = v.user_id
    join public.lessons l on l.id = v.lesson_id
    where v.viewed_at >= v_start
  ),
  topic_rows as (
    select unit_id, sum(reply) as replies, sum(lesson_view) as lesson_views, count(distinct user_id) as n
    from unit_events
    group by unit_id
    having count(distinct user_id) >= 5
    order by sum(reply) + sum(lesson_view) desc, unit_id
    limit 10
  ),
  struggle_rows as (
    select tm.unit_id, round(avg(tm.score), 1) as average_score, count(*) as n
    from public.topic_mastery tm join students s on s.id = tm.user_id
    where tm.updated_at >= v_start
    group by tm.unit_id
    having count(*) >= 5
    order by avg(tm.score), tm.unit_id
    limit 5
  ),
  month_active as (
    select d.user_id from public.study_days d
    where d.day >= v_month and d.seconds > 0
    union
    select m.user_id from public.chat_messages m
    where m.role = 'user' and m.created_at >= v_month_start
    union
    select v.user_id from public.lesson_views v where v.viewed_at >= v_month_start
  ),
  tutor as (
    select
      count(*) as replies,
      count(*) filter (where outcome = 'ok') as ok,
      count(*) filter (where outcome = 'failed') as failed,
      count(*) filter (where outcome = 'blocked') as blocked,
      percentile_cont(0.5) within group (order by first_text_ms)
        filter (where outcome = 'ok' and first_text_ms is not null) as median_ms
    from public.ai_calls
    where kind = 'tutor' and created_at >= v_start
  )
  select jsonb_build_object(
    'period', jsonb_build_object('from', to_char(v_from, 'YYYY-MM-DD'), 'to', to_char(v_to, 'YYYY-MM-DD')),
    'recordedSince', jsonb_build_object(
      'aiCalls', (select to_char(min(created_at) at time zone v_tz, 'YYYY-MM-DD') from public.ai_calls),
      'lessonViews', (select to_char(min(viewed_at) at time zone v_tz, 'YYYY-MM-DD') from public.lesson_views),
      'studentSchools', (
        select to_char(min(updated_at) at time zone v_tz, 'YYYY-MM-DD')
        from public.profiles where role = 'student' and school_status is not null
      )
    ),
    'activeStudents', (select case when count(*) between 1 and 4 then null else count(*) end from active),
    'schoolsUsing', (select count(*) from school_counts),
    'schools', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'group', r.grp, 'id', r.id, 'name', r.name, 'zone', r.zone,
        'activeStudents', r.students, 'teachers', r.teachers, 'classes', r.classes
      ) order by r.group_order, r.students desc nulls last, r.name), '[]'::jsonb)
      from school_rows r
    ),
    'hours', (
      select jsonb_agg(jsonb_build_object(
        'dow', c.dow, 'hour', c.hr,
        'students', case when coalesce(h.n, 0) between 1 and 4 then null else coalesce(h.n, 0) end
      ) order by c.dow, c.hr)
      from cells c left join hour_counts h on h.dow = c.dow and h.hr = c.hr
    ),
    'hourOfDay', (
      select jsonb_agg(jsonb_build_object(
        'hour', g.hr,
        'students', case when coalesce(h.n, 0) between 1 and 4 then null else coalesce(h.n, 0) end
      ) order by g.hr)
      from generate_series(0, 23) g(hr) left join hour_of_day h on h.hr = g.hr
    ),
    'topics', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'unitId', u.id, 'subjectId', u.subject_id, 'grade', u.grade, 'title', u.title,
        'tutorReplies', t.replies, 'lessonViews', t.lesson_views, 'students', t.n
      ) order by t.replies + t.lesson_views desc, u.id), '[]'::jsonb)
      from topic_rows t join public.units u on u.id = t.unit_id
    ),
    'struggling', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'unitId', u.id, 'subjectId', u.subject_id, 'grade', u.grade, 'title', u.title,
        'averageScore', sr.average_score::float8, 'students', sr.n
      ) order by sr.average_score, u.id), '[]'::jsonb)
      from struggle_rows sr join public.units u on u.id = sr.unit_id
    ),
    'ai', (
      select jsonb_build_object(
        'costUsdThisMonth', coalesce((select sum(cost_usd) from public.ai_calls where created_at >= v_month_start), 0)::float8,
        'costUsdLastMonth', coalesce((
          select sum(cost_usd) from public.ai_calls
          where created_at >= v_last_month_start and created_at < v_month_start
        ), 0)::float8,
        'activeStudentsThisMonth', (
          select count(*) from month_active ma join students s on s.id = ma.user_id
        ),
        'tutorReplies', tu.replies,
        'tutorOk', tu.ok,
        'tutorFailed', tu.failed,
        'medianFirstTextMs', round(tu.median_ms)::int,
        'failedShare', case when tu.ok + tu.failed = 0 then null else (tu.failed::float8 / (tu.ok + tu.failed)) end,
        'safetyBlocks', tu.blocked
      )
      from tutor tu
    ),
    'usdToMur', (
      select jsonb_build_object('rate', r.usd_to_mur::float8, 'setAt', to_char(r.set_at at time zone v_tz, 'YYYY-MM-DD'))
      from public.usd_rates r order by r.set_at desc, r.id desc limit 1
    )
  ) into v_result;

  return v_result;
end;
$$;
revoke all on function public.ministry_insights(int) from public, anon;
grant execute on function public.ministry_insights(int) to authenticated;
