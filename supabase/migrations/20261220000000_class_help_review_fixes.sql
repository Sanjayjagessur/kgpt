-- Review fixes for "who needs help":
-- 1. Practice left undone past 14 days can be set again (it was stuck as pending).
-- 2. One malformed stored question or attempt no longer breaks a class's results.

create or replace function public.class_recent_attempts(p_class_id uuid)
returns table (
  student_id uuid,
  display_name text,
  unit_id uuid,
  unit_title jsonb,
  source text,
  locale text,
  completed_at timestamptz,
  score numeric,
  questions jsonb,
  answers jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.teaches_active_class(p_class_id) then
    raise exception 'not_allowed';
  end if;
  return query
    with members as (
      select m.student_id from public.class_members m where m.class_id = p_class_id
    ),
    class_units as (
      select u.id, u.title from public.units u
      join public.classes c on c.id = p_class_id
      where u.subject_id = c.subject_id and u.grade = c.grade
    ),
    attempts as (
      select a.user_id, a.unit_id, 'check'::text as source, a.locale::text as locale, a.completed_at,
             null::numeric as score, a.questions, a.answers
      from public.check_attempts a
      where a.user_id in (select ms.student_id from members ms)
        and a.unit_id in (select cu.id from class_units cu)
        and a.completed_at > now() - interval '30 days'
      union all
      select q.user_id, q.unit_id, 'quiz', q.locale::text, q.completed_at, q.score, q.questions, q.answers
      from public.quiz_attempts q
      where q.user_id in (select ms.student_id from members ms)
        and q.unit_id in (select cu.id from class_units cu)
        and q.completed_at > now() - interval '30 days'
    ),
    latest as (
      select distinct on (a.user_id, a.unit_id) a.*
      from attempts a
      order by a.user_id, a.unit_id, a.completed_at desc
    )
    select l.user_id, p.display_name, l.unit_id, cu.title, l.source, l.locale, l.completed_at, l.score,
      case when jsonb_typeof(l.questions) = 'array' then coalesce((
        -- Odd entries stay in place (so answers still line up) but lose nothing they don't have.
        select jsonb_agg(
          case when jsonb_typeof(e.q) = 'object' then e.q - 'explanation' - 'lessonPositions' - 'prerequisite' else e.q end
          order by e.i)
        from jsonb_array_elements(l.questions) with ordinality as e(q, i)
      ), '[]'::jsonb) else '[]'::jsonb end,
      l.answers
    from latest l
    join public.profiles p on p.id = l.user_id
    join class_units cu on cu.id = l.unit_id
    order by l.completed_at desc;
end;
$$;

-- Sets practice on one unit for the given students who are current members.
-- Returns how many were made or restarted (recent pending ones are not repeated).
create or replace function public.assign_practice(p_class_id uuid, p_unit_id uuid, p_student_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not private.teaches_active_class(p_class_id) or coalesce(cardinality(p_student_ids), 0) > 200 then
    raise exception 'not_allowed';
  end if;
  if not exists (
    select 1 from public.units u join public.classes c on c.id = p_class_id
    where u.id = p_unit_id and u.subject_id = c.subject_id and u.grade = c.grade
  ) then
    raise exception 'invalid_unit';
  end if;
  insert into public.practice_assignments (class_id, student_id, unit_id)
  select p_class_id, m.student_id, p_unit_id
  from public.class_members m
  where m.class_id = p_class_id and m.student_id = any (p_student_ids)
  -- Practice left undone for 14 days is hidden from the student; setting it again restarts it.
  on conflict (class_id, student_id, unit_id) where completed_at is null
  do update set created_at = now()
  where public.practice_assignments.created_at <= now() - interval '14 days';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
