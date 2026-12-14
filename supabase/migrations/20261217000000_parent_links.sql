-- Parent reports: one private link per student, a one-time parent confirmation,
-- one report built in one place for the parent page and the teacher, and a Ministry count.
-- Spec: docs/superpowers/specs/2026-12-14-parent-reports-design.md

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Links. The token is kept (so the student and teacher can re-send it) and hashed for lookup.
-- RLS on with no policies: only the functions below reach this table.
-- ---------------------------------------------------------------------------
create table public.parent_links (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles (id) on delete cascade,
  token text not null unique,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  replaced_at timestamptz
);
alter table public.parent_links enable row level security;
-- One current link per student.
create unique index parent_links_current_idx on public.parent_links (student_id) where replaced_at is null;
create index parent_links_student_idx on public.parent_links (student_id);

alter table public.parent_consents
  add column parent_link_id uuid references public.parent_links (id) on delete set null;
create index parent_consents_link_idx on public.parent_consents (parent_link_id);

-- ---------------------------------------------------------------------------
-- Helpers (private)
-- ---------------------------------------------------------------------------
create or replace function private.parent_token_hash(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(p_token, 'sha256'), 'hex');
$$;

/** The student's current link, created on first use. */
create or replace function private.ensure_parent_link(p_student_id uuid)
returns public.parent_links
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.parent_links;
  v_token text;
begin
  select * into v_link from public.parent_links
    where student_id = p_student_id and replaced_at is null;
  if found then
    return v_link;
  end if;
  v_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  insert into public.parent_links (student_id, token, token_hash)
    values (p_student_id, v_token, private.parent_token_hash(v_token))
    on conflict (student_id) where replaced_at is null do nothing;
  select * into v_link from public.parent_links
    where student_id = p_student_id and replaced_at is null;
  return v_link;
end;
$$;

/** The current link for a token, or null (unknown, malformed or replaced). */
create or replace function private.parent_link_by_token(p_token text)
returns public.parent_links
language sql
stable
security definer
set search_path = ''
as $$
  select l.* from public.parent_links l
  where p_token ~ '^[A-Za-z0-9_-]{43}$'
    and l.token_hash = private.parent_token_hash(p_token)
    and l.replaced_at is null;
$$;

create or replace function private.parent_link_info(p_link public.parent_links)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'token', p_link.token,
    'createdAt', p_link.created_at,
    'consents', coalesce((
      select jsonb_agg(jsonb_build_object('parentName', c.parent_name, 'consentedAt', c.consented_at)
        order by c.consented_at)
      from public.parent_consents c where c.parent_link_id = p_link.id
    ), '[]'::jsonb)
  );
$$;

create or replace function private.first_name(p_display_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(split_part(btrim(coalesce(p_display_name, '')), ' ', 1), '');
$$;

/**
 * The weekly report for one student. Progress only: never chats, notes, answers,
 * class, school or teacher. Dates in Mauritius time.
 */
create or replace function private.parent_report(p_student_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Indian/Mauritius')::date;
  v_profile record;
  v_anchor date;
  v_streak int := 0;
begin
  select p.display_name, p.grade into v_profile from public.profiles p where p.id = p_student_id;

  -- Streak: consecutive studied days ending today, or yesterday if today has none yet.
  select case
    when exists (select 1 from public.study_days where user_id = p_student_id and day = v_today and seconds > 0) then v_today
    when exists (select 1 from public.study_days where user_id = p_student_id and day = v_today - 1 and seconds > 0) then v_today - 1
  end into v_anchor;
  if v_anchor is not null then
    select count(*) into v_streak from (
      select d.day, row_number() over (order by d.day desc) as rn
      from public.study_days d
      where d.user_id = p_student_id and d.seconds > 0 and d.day <= v_anchor
    ) x
    where x.day = v_anchor - (x.rn - 1)::int;
  end if;

  return jsonb_build_object(
    'firstName', private.first_name(v_profile.display_name),
    'grade', v_profile.grade,
    'madeOn', to_char(v_today, 'YYYY-MM-DD'),
    'weekSeconds', (
      select coalesce(sum(seconds), 0) from public.study_days
      where user_id = p_student_id and day between v_today - 6 and v_today
    ),
    'streakDays', v_streak,
    'unitsTotal', (
      select count(*) from public.units u
      join public.student_subjects ss on ss.subject_id = u.subject_id and ss.user_id = p_student_id
      where u.grade = v_profile.grade
    ),
    'unitsMastered', (
      select count(*) from public.topic_mastery m
      join public.units u on u.id = m.unit_id
      join public.student_subjects ss on ss.subject_id = u.subject_id and ss.user_id = p_student_id
      where m.user_id = p_student_id and m.level = 'mastered' and u.grade = v_profile.grade
    ),
    'checks', coalesce((
      select jsonb_agg(c.item order by c.completed_at desc) from (
        select a.completed_at, jsonb_build_object(
          'unitTitle', u.title,
          'subjectId', u.subject_id,
          'known', (
            select count(*) from jsonb_array_elements(coalesce(a.result -> 'lessons', '[]'::jsonb)) e
            where e ->> 'status' = 'known'
          ),
          'total', jsonb_array_length(coalesce(a.result -> 'lessons', '[]'::jsonb)),
          'completedOn', to_char(a.completed_at at time zone 'Indian/Mauritius', 'YYYY-MM-DD')
        ) as item
        from public.check_attempts a
        join public.units u on u.id = a.unit_id
        where a.user_id = p_student_id and a.completed_at is not null and a.result is not null
          and a.completed_at >= now() - interval '30 days'
        order by a.completed_at desc
        limit 5
      ) c
    ), '[]'::jsonb),
    'workOn', coalesce((
      select jsonb_agg(w.item order by w.score, w.updated_at desc) from (
        select m.score, m.updated_at, jsonb_build_object(
          'unitTitle', u.title, 'subjectId', u.subject_id, 'score', m.score::float8
        ) as item
        from public.topic_mastery m
        join public.units u on u.id = m.unit_id
        where m.user_id = p_student_id and m.level = 'learning'
        order by m.score, m.updated_at desc
        limit 3
      ) w
    ), '[]'::jsonb)
  );
end;
$$;

/** Caller is the class's teacher and the student is a current member. */
create or replace function private.teacher_has_student(p_class_id uuid, p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.classes c
    join public.class_members m on m.class_id = c.id
    where c.id = p_class_id and c.teacher_id = (select auth.uid()) and m.student_id = p_student_id
  );
$$;

-- ---------------------------------------------------------------------------
-- Student: see, create and replace their own link
-- ---------------------------------------------------------------------------
create or replace function public.my_parent_link()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_role('student') then
    raise exception 'not_allowed';
  end if;
  return private.parent_link_info(private.ensure_parent_link((select auth.uid())));
end;
$$;

create or replace function public.replace_parent_link()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_role('student') then
    raise exception 'not_allowed';
  end if;
  update public.parent_links set replaced_at = now()
    where student_id = (select auth.uid()) and replaced_at is null;
  return private.parent_link_info(private.ensure_parent_link((select auth.uid())));
end;
$$;

-- ---------------------------------------------------------------------------
-- Parent page (no sign-in)
-- ---------------------------------------------------------------------------
create or replace function public.parent_link_state(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_link public.parent_links := private.parent_link_by_token(p_token);
begin
  if v_link.id is null then
    return jsonb_build_object('valid', false, 'firstName', null);
  end if;
  return jsonb_build_object('valid', true, 'firstName', (
    select private.first_name(p.display_name) from public.profiles p where p.id = v_link.student_id
  ));
end;
$$;

create or replace function public.confirm_parent(p_token text, p_parent_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.parent_links := private.parent_link_by_token(p_token);
  v_name text := btrim(coalesce(p_parent_name, ''));
  v_id uuid;
begin
  if v_link.id is null then
    raise exception 'invalid_link';
  end if;
  if char_length(v_name) not between 1 and 80 then
    raise exception 'invalid_name';
  end if;
  insert into public.parent_consents (student_id, parent_link_id, parent_name, terms_version)
    values (v_link.student_id, v_link.id, v_name, 'parent-link-2026-12')
    returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.parent_report_by_token(p_token text, p_consent_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_link public.parent_links := private.parent_link_by_token(p_token);
begin
  if v_link.id is null or not exists (
    select 1 from public.parent_consents c where c.id = p_consent_id and c.parent_link_id = v_link.id
  ) then
    return null;
  end if;
  return private.parent_report(v_link.student_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Teacher: one student's report and link; parent status for a class
-- ---------------------------------------------------------------------------
create or replace function public.class_student_report(p_class_id uuid, p_student_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.parent_links;
begin
  if not private.teacher_has_student(p_class_id, p_student_id) then
    raise exception 'not_allowed';
  end if;
  v_link := private.ensure_parent_link(p_student_id);
  return private.parent_report(p_student_id) || jsonb_build_object(
    'link', v_link.token,
    'connected', exists (select 1 from public.parent_consents c where c.parent_link_id = v_link.id)
  );
end;
$$;

create or replace function public.class_parent_status(p_class_id uuid)
returns table (student_id uuid, connected boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = (select auth.uid())) then
    raise exception 'not_allowed';
  end if;
  return query
    select m.student_id, exists (
      select 1 from public.parent_links l
      join public.parent_consents c on c.parent_link_id = l.id
      where l.student_id = m.student_id and l.replaced_at is null
    )
    from public.class_members m where m.class_id = p_class_id;
end;
$$;

revoke all on function private.ensure_parent_link(uuid) from public, anon, authenticated;
revoke all on function private.parent_link_by_token(text) from public, anon, authenticated;
revoke all on function private.parent_link_info(public.parent_links) from public, anon, authenticated;
revoke all on function private.parent_report(uuid) from public, anon, authenticated;
revoke all on function private.teacher_has_student(uuid, uuid) from public, anon, authenticated;

revoke all on function public.my_parent_link() from public, anon;
revoke all on function public.replace_parent_link() from public, anon;
revoke all on function public.parent_link_state(text) from public;
revoke all on function public.confirm_parent(text, text) from public;
revoke all on function public.parent_report_by_token(text, uuid) from public;
revoke all on function public.class_student_report(uuid, uuid) from public, anon;
revoke all on function public.class_parent_status(uuid) from public, anon;
grant execute on function public.my_parent_link() to authenticated;
grant execute on function public.replace_parent_link() to authenticated;
grant execute on function public.parent_link_state(text) to anon, authenticated;
grant execute on function public.confirm_parent(text, text) to anon, authenticated;
grant execute on function public.parent_report_by_token(text, uuid) to anon, authenticated;
grant execute on function public.class_student_report(uuid, uuid) to authenticated;
grant execute on function public.class_parent_status(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Ministry: parents connected (students with a confirmed parent on their current link).
-- Copied from 20261216000000 with one new key; 1 to 4 are hidden like every other count.
-- ---------------------------------------------------------------------------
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
    'parentsConnected', (
      select case when count(*) between 1 and 4 then null else count(*) end
      from (
        select distinct l.student_id from public.parent_links l
        join public.parent_consents c on c.parent_link_id = l.id
        where l.replaced_at is null
      ) pc
    ),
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
