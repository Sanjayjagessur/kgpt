-- Who needs help: class results for teachers and teacher-assigned practice.

-- The language a quiz was drawn in (null for quizzes taken before this change).
alter table public.quiz_attempts add column locale public.locale_code;

-- Practice a teacher sets a student on one unit. All access goes through the
-- functions below, so no policies.
create table public.practice_assignments (
  id bigint generated always as identity primary key,
  class_id uuid not null references public.classes (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  quiz_attempt_id bigint references public.quiz_attempts (id) on delete set null,
  score numeric(5, 2)
);
alter table public.practice_assignments enable row level security;
create unique index practice_assignments_pending_idx
  on public.practice_assignments (class_id, student_id, unit_id) where completed_at is null;
create index practice_assignments_student_unit_idx on public.practice_assignments (student_id, unit_id);
create index practice_assignments_class_idx on public.practice_assignments (class_id);
create index practice_assignments_unit_idx on public.practice_assignments (unit_id);
create index practice_assignments_quiz_idx on public.practice_assignments (quiz_attempt_id);

-- Any quiz on the unit finished after the practice was set completes it, in every class.
create or replace function private.complete_practice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.practice_assignments
  set completed_at = new.completed_at, quiz_attempt_id = new.id, score = new.score
  where student_id = new.user_id and unit_id = new.unit_id
    and completed_at is null and created_at <= new.completed_at;
  return new;
end;
$$;
revoke all on function private.complete_practice() from public, anon, authenticated;

create trigger quiz_attempts_complete_practice
  after update of completed_at on public.quiz_attempts
  for each row
  when (old.completed_at is null and new.completed_at is not null)
  execute function private.complete_practice();

-- The caller teaches this class and it has not ended.
create or replace function private.teaches_active_class(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.classes c
    where c.id = p_class_id and c.teacher_id = (select auth.uid()) and c.archived_at is null
  );
$$;
revoke all on function private.teaches_active_class(uuid) from public, anon, authenticated;

-- Latest completed starting check or quiz in the last 30 days, per current
-- member and unit of the class's subject and grade. Explanations stay out.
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
      coalesce((
        select jsonb_agg(e.q - 'explanation' - 'lessonPositions' - 'prerequisite' order by e.i)
        from jsonb_array_elements(l.questions) with ordinality as e(q, i)
      ), '[]'::jsonb),
      l.answers
    from latest l
    join public.profiles p on p.id = l.user_id
    join class_units cu on cu.id = l.unit_id
    order by l.completed_at desc;
end;
$$;

-- The class's practice for its current members.
create or replace function public.class_practice(p_class_id uuid)
returns table (student_id uuid, unit_id uuid, created_at timestamptz, completed_at timestamptz, score numeric)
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
    select a.student_id, a.unit_id, a.created_at, a.completed_at, a.score
    from public.practice_assignments a
    join public.class_members m on m.class_id = a.class_id and m.student_id = a.student_id
    where a.class_id = p_class_id
    order by a.created_at desc;
end;
$$;

-- Sets practice on one unit for the given students who are current members.
-- Returns how many new assignments were made (pending ones are not repeated).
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
  on conflict (class_id, student_id, unit_id) where completed_at is null do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The calling student's pending practice: active classes they are still in,
-- set in the last 14 days, one row per unit.
create or replace function public.my_practice()
returns table (unit_id uuid, assigned_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.unit_id, min(a.created_at)
  from public.practice_assignments a
  join public.classes c on c.id = a.class_id and c.archived_at is null
  join public.class_members m on m.class_id = a.class_id and m.student_id = a.student_id
  where a.student_id = (select auth.uid())
    and a.completed_at is null
    and a.created_at > now() - interval '14 days'
  group by a.unit_id
  order by min(a.created_at);
$$;

revoke all on function public.class_recent_attempts(uuid) from public, anon;
revoke all on function public.class_practice(uuid) from public, anon;
revoke all on function public.assign_practice(uuid, uuid, uuid[]) from public, anon;
revoke all on function public.my_practice() from public, anon;
grant execute on function public.class_recent_attempts(uuid) to authenticated;
grant execute on function public.class_practice(uuid) to authenticated;
grant execute on function public.assign_practice(uuid, uuid, uuid[]) to authenticated;
grant execute on function public.my_practice() to authenticated;
