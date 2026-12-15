-- "Where you are": one calculation of a student's standing, weak topics and strengths,
-- used by the student's Progress page, the parent page and the teacher's WhatsApp report,
-- so all three always agree. Results only: never chats, notes or anything the student wrote.
--
-- A topic needs work when any of these is true (the student's latest results, not their best):
--   quiz       latest quiz below 60%
--   check      starting check below 50% right, and it is newer than any quiz (the teacher
--              app's "struggling" rule), unless every lesson has since been finished at 60%+
--   lessons    average lesson check below 60%
--   exam       exam practice below 50% of the marks (latest attempt per
--              question, once at least two questions are answered)
--   mock       5 or more marks lost in the newest marked mock of the subject, unless a later
--              quiz on the topic scored 80%+
--   flashcards 3 or more cards that keep being forgotten

create or replace function private.progress_insights(p_student_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with
  me as (
    select p.grade from public.profiles p where p.id = p_student_id
  ),
  my_subjects as (
    select ss.subject_id from public.student_subjects ss where ss.user_id = p_student_id
  ),
  mocks as (
    select distinct on (p.subject_id)
      p.subject_id, a.total, coalesce(a.submitted_at, a.created_at) as at, a.result
    from public.mock_attempts a
    join public.mock_papers p on p.id = a.paper_id
    join my_subjects s on s.subject_id = p.subject_id
    where a.user_id = p_student_id and a.status = 'marked' and a.total is not null
    order by p.subject_id, coalesce(a.submitted_at, a.created_at) desc
  ),
  mock_lost as (
    select u.id as unit_id, max((w.e ->> 'lost')::numeric) as lost, max(m.at) as at
    from mocks m
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(m.result -> 'weakUnits') = 'array' then m.result -> 'weakUnits' else '[]'::jsonb end
    ) as w(e)
    join public.units u on u.id::text = w.e ->> 'unitId'
    where jsonb_typeof(w.e -> 'lost') = 'number'
    group by u.id
  ),
  -- Topics of the student's own grade and subjects, plus topics from earlier grades that a mock tested.
  my_units as (
    select u.id, u.subject_id, u.position, u.title, u.grade = me.grade as in_grade
    from public.units u
    cross join me
    join my_subjects s on s.subject_id = u.subject_id
    where u.grade = me.grade or u.id in (select ml.unit_id from mock_lost ml)
  ),
  quizzes as (
    select distinct on (q.unit_id) q.unit_id, q.score, q.completed_at
    from public.quiz_attempts q
    where q.user_id = p_student_id and q.completed_at is not null and q.score is not null
    order by q.unit_id, q.completed_at desc
  ),
  checks as (
    select distinct on (a.unit_id) a.unit_id, a.completed_at, (
      select 100.0 * count(*) filter (
        where e.q ->> 'correctOption' = a.answers ->> (e.i - 1)::int
      ) / nullif(count(*), 0)
      from jsonb_array_elements(a.questions) with ordinality as e(q, i)
    ) as percent
    from public.check_attempts a
    where a.user_id = p_student_id and a.completed_at is not null
    order by a.unit_id, a.completed_at desc
  ),
  lesson_results as (
    select l.unit_id,
      count(*) as lessons,
      count(*) filter (where lp.status = 'completed') as done,
      avg(lp.best_score) filter (where lp.status = 'completed') as average
    from public.lessons l
    left join public.lesson_progress lp on lp.lesson_id = l.id and lp.user_id = p_student_id
    where l.unit_id in (select mu.id from my_units mu)
    group by l.unit_id
  ),
  exam_results as (
    select x.unit_id, 100.0 * sum(x.awarded) / nullif(sum(x.marks), 0) as percent
    from (
      select distinct on (ea.question_id) q.unit_id, ea.awarded_marks as awarded, (
        select coalesce(sum((p.e ->> 'marks')::numeric), 0) from jsonb_array_elements(q.mark_scheme) as p(e)
      ) as marks
      from public.exam_attempts ea
      join public.exam_questions q on q.id = ea.question_id
      where ea.user_id = p_student_id
      order by ea.question_id, ea.created_at desc
    ) x
    where x.marks > 0
    group by x.unit_id
    having count(*) >= 2
  ),
  hard_cards as (
    select f.unit_id, count(*) as n
    from public.flashcards f
    where f.user_id = p_student_id and f.ease < 2.1 and f.last_reviewed_at is not null
    group by f.unit_id
  ),
  facts as (
    select mu.*,
      tm.level,
      qz.score as quiz,
      lr.average as lessons,
      coalesce(lr.done, 0) as done,
      coalesce(lr.lessons, 0) as total,
      case when er.percent > 100 then 100 else er.percent end as exam,
      case
        when ck.percent < 50
          and (qz.completed_at is null or ck.completed_at > qz.completed_at)
          and not (coalesce(lr.lessons, 0) > 0 and lr.done = lr.lessons and coalesce(lr.average, 0) >= 60)
        then ck.percent
      end as weak_check,
      case when ml.lost >= 5 and not (coalesce(qz.score, 0) >= 80 and qz.completed_at > ml.at) then ml.lost end as weak_mock,
      case when hc.n >= 3 then hc.n end as weak_cards
    from my_units mu
    left join public.topic_mastery tm on tm.unit_id = mu.id and tm.user_id = p_student_id
    left join quizzes qz on qz.unit_id = mu.id
    left join checks ck on ck.unit_id = mu.id
    left join lesson_results lr on lr.unit_id = mu.id
    left join exam_results er on er.unit_id = mu.id
    left join mock_lost ml on ml.unit_id = mu.id
    left join hard_cards hc on hc.unit_id = mu.id
  ),
  judged as (
    select f.*,
      (select avg(v) from unnest(array[f.quiz, f.lessons, f.exam]) v) as average,
      -- Lowest result, 0 to 100; puts the weakest topic first. Null when nothing is weak.
      least(
        case when f.quiz < 60 then f.quiz end,
        f.weak_check,
        case when f.lessons < 60 then f.lessons end,
        case when f.exam < 50 then f.exam end,
        case when f.weak_mock is not null then greatest(60 - 2 * f.weak_mock, 0) end,
        case when f.weak_cards is not null then 60 end
      ) as severity,
      to_jsonb(array_remove(array[
        case when f.quiz < 60 then jsonb_build_object('kind', 'quiz', 'value', round(f.quiz)) end,
        case when f.weak_mock is not null then jsonb_build_object('kind', 'mock', 'value', f.weak_mock) end,
        case when f.exam < 50 then jsonb_build_object('kind', 'exam', 'value', round(f.exam)) end,
        case when f.lessons < 60 then jsonb_build_object('kind', 'lessons', 'value', round(f.lessons)) end,
        case when f.weak_check is not null then jsonb_build_object('kind', 'check', 'value', round(f.weak_check)) end,
        case when f.weak_cards is not null then jsonb_build_object('kind', 'flashcards', 'value', f.weak_cards) end
      ], null)) as reasons
    from facts f
  ),
  -- A label needs a marked mock or results in at least two topics; until then the student is
  -- "starting". Results in a single topic never pull a mock mark up or down.
  standing as (
    select s.subject_id,
      count(j.id) filter (where j.in_grade) as units,
      count(j.id) filter (where j.in_grade and j.level = 'mastered') as mastered,
      count(j.average) as measured,
      avg(j.average) as average
    from my_subjects s
    left join judged j on j.subject_id = s.subject_id
    group by s.subject_id
  ),
  labelled as (
    select st.*, m.total as mock_total, m.at as mock_at,
      case
        when st.measured >= 2 then (select avg(v) from unnest(array[st.average, m.total::numeric]) v)
        else m.total::numeric
      end as result
    from standing st
    left join mocks m on m.subject_id = st.subject_id
  )
  select jsonb_build_object(
    'standing', coalesce((
      select jsonb_agg(jsonb_build_object(
        'subjectId', l.subject_id,
        'level', case
          when l.result is null then 'starting'
          when l.result < 50 then 'needs_work'
          when l.result < 75 then 'getting_there'
          else 'strong'
        end,
        'mastered', l.mastered,
        'units', l.units,
        'mock', case when l.mock_total is not null then jsonb_build_object(
          'total', l.mock_total,
          'on', to_char(l.mock_at at time zone 'Indian/Mauritius', 'YYYY-MM-DD')
        ) end
      ) order by l.subject_id)
      from labelled l
    ), '[]'::jsonb),
    'focus', coalesce((
      select jsonb_agg(jsonb_build_object(
        'unitId', w.id, 'unitTitle', w.title, 'subjectId', w.subject_id, 'position', w.position,
        'inGrade', w.in_grade, 'score', round(w.severity, 2)::float8, 'reasons', w.reasons
      ) order by w.severity, jsonb_array_length(w.reasons) desc, w.position, w.id)
      from (
        select * from judged j where j.severity is not null
        order by j.severity, jsonb_array_length(j.reasons) desc, j.position, j.id
        limit 5
      ) w
    ), '[]'::jsonb),
    'strengths', coalesce((
      select jsonb_agg(jsonb_build_object(
        'unitId', g.id, 'unitTitle', g.title, 'subjectId', g.subject_id, 'position', g.position,
        'mastered', g.is_mastered, 'percent', round(g.average)
      ) order by g.is_mastered desc, g.average desc nulls last, g.position, g.id)
      from (
        select j.*, coalesce(j.level = 'mastered', false) as is_mastered
        from judged j
        where j.severity is null and (j.level = 'mastered' or j.average >= 75)
        order by is_mastered desc, j.average desc nulls last, j.position, j.id
        limit 3
      ) g
    ), '[]'::jsonb)
  );
$$;
revoke all on function private.progress_insights(uuid) from public, anon, authenticated;

-- The signed-in student's own insights.
create or replace function public.my_progress_insights()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when (select auth.uid()) is null then null
    else private.progress_insights((select auth.uid())) end;
$$;
revoke all on function public.my_progress_insights() from public, anon;
grant execute on function public.my_progress_insights() to authenticated;

-- The parent and teacher report. Copied from 20261217000000; every existing key keeps its shape.
-- Changes: workOn now comes from the shared focus list (topics that really need work), and
-- standing, focus, strengths, weekSecondsPrev and nextExamOn are new.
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
  v_insights jsonb := private.progress_insights(p_student_id);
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

  return v_insights || jsonb_build_object(
    'firstName', private.first_name(v_profile.display_name),
    'grade', v_profile.grade,
    'madeOn', to_char(v_today, 'YYYY-MM-DD'),
    'weekSeconds', (
      select coalesce(sum(seconds), 0) from public.study_days
      where user_id = p_student_id and day between v_today - 6 and v_today
    ),
    'weekSecondsPrev', (
      select coalesce(sum(seconds), 0) from public.study_days
      where user_id = p_student_id and day between v_today - 13 and v_today - 7
    ),
    -- The date only: the exam's label is the student's own words.
    'nextExamOn', (
      select to_char(min(e.exam_date), 'YYYY-MM-DD') from public.student_exams e
      where e.user_id = p_student_id and e.exam_date >= v_today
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
      select jsonb_agg(jsonb_build_object(
        'unitTitle', f.e -> 'unitTitle', 'subjectId', f.e -> 'subjectId', 'score', f.e -> 'score'
      ) order by f.i)
      from jsonb_array_elements(v_insights -> 'focus') with ordinality as f(e, i)
      where f.i <= 3
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function private.parent_report(uuid) from public, anon, authenticated;
