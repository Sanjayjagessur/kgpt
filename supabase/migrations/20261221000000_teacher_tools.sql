-- Teacher tools: saved tests, lesson plans, worksheets and quick checks; one
-- student's progress for their teacher; AI usage from the teacher app.

-- ---------------------------------------------------------------------------
-- Saved resources. A teacher's own documents: no student data is stored here.
-- ---------------------------------------------------------------------------
create table public.teacher_resources (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('test', 'lesson_plan', 'worksheet', 'quick_check')),
  status text not null default 'writing' check (status in ('writing', 'ready', 'failed')),
  title text not null check (char_length(title) between 1 and 160),
  subject_id text not null references public.subjects (id),
  grade smallint not null check (grade between 7 and 13),
  class_id uuid references public.classes (id) on delete set null,
  options jsonb not null default '{}'::jsonb check (octet_length(options::text) <= 20000),
  content jsonb check (octet_length(content::text) <= 800000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index teacher_resources_teacher_idx on public.teacher_resources (teacher_id, created_at desc);
create index teacher_resources_class_idx on public.teacher_resources (class_id);
create index teacher_resources_subject_idx on public.teacher_resources (subject_id);
create trigger teacher_resources_updated_at before update on public.teacher_resources
  for each row execute function private.set_updated_at();
alter table public.teacher_resources enable row level security;

-- Only an approved teacher, and only their own rows. A class can only be one they teach.
create policy "teacher own resources" on public.teacher_resources for all to authenticated
  using (
    (select auth.uid()) = teacher_id
    and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'teacher')
  )
  with check (
    (select auth.uid()) = teacher_id
    and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'teacher')
    and (class_id is null or exists (
      select 1 from public.classes c where c.id = class_id and c.teacher_id = (select auth.uid())
    ))
  );

-- ---------------------------------------------------------------------------
-- One student's progress in the class's subject, for the class's teacher.
-- Lessons, mastery, mock exam marks and study time. Never chats or notes.
-- Null when the student is not a current member.
-- ---------------------------------------------------------------------------
create or replace function public.class_student_progress(p_class_id uuid, p_student_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_subject text;
  v_grade smallint;
  v_today date := (now() at time zone 'Indian/Mauritius')::date;
begin
  if not private.teaches_active_class(p_class_id) then
    raise exception 'not_allowed';
  end if;
  if not exists (
    select 1 from public.class_members m where m.class_id = p_class_id and m.student_id = p_student_id
  ) then
    return null;
  end if;
  select c.subject_id, c.grade into v_subject, v_grade from public.classes c where c.id = p_class_id;
  return jsonb_build_object(
    'name', (select p.display_name from public.profiles p where p.id = p_student_id),
    'lastStudied', (select max(d.day) from public.study_days d where d.user_id = p_student_id and d.seconds > 0),
    'weekSeconds', (
      select coalesce(sum(d.seconds), 0) from public.study_days d
      where d.user_id = p_student_id and d.day > v_today - 7
    ),
    'units', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'unitId', u.id,
        'title', u.title,
        'lessons', (select count(*) from public.lessons l where l.unit_id = u.id),
        'lessonsDone', (
          select count(*) from public.lessons l
          join public.lesson_progress lp on lp.lesson_id = l.id and lp.user_id = p_student_id
          where l.unit_id = u.id and lp.completed_at is not null
        ),
        'level', tm.level,
        'score', tm.score
      ) order by u.position), '[]'::jsonb)
      from public.units u
      left join public.topic_mastery tm on tm.unit_id = u.id and tm.user_id = p_student_id
      where u.subject_id = v_subject and u.grade = v_grade
    ),
    'mocks', (
      select coalesce(jsonb_agg(m.entry order by m.at desc), '[]'::jsonb)
      from (
        select coalesce(a.submitted_at, a.created_at) as at, jsonb_build_object(
          'submittedAt', coalesce(a.submitted_at, a.created_at),
          'total', a.total,
          'grade', a.grade,
          'weakUnits', (
            select coalesce(jsonb_agg(jsonb_build_object('title', u.title, 'lost', w.e -> 'lost') order by w.i), '[]'::jsonb)
            from jsonb_array_elements(
              case when jsonb_typeof(a.result -> 'weakUnits') = 'array' then a.result -> 'weakUnits' else '[]'::jsonb end
            ) with ordinality as w(e, i)
            join public.units u on u.id::text = w.e ->> 'unitId'
            where w.i <= 5
          )
        ) as entry
        from public.mock_attempts a
        join public.mock_papers p on p.id = a.paper_id and p.subject_id = v_subject
        where a.user_id = p_student_id and a.status = 'marked' and a.total is not null
        order by 1 desc
        limit 5
      ) m
    )
  );
end;
$$;
revoke all on function public.class_student_progress(uuid, uuid) from public, anon;
grant execute on function public.class_student_progress(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- AI usage from the teacher app, for the Ministry cost figures. The teacher app
-- never holds the service role, so teachers' calls are logged through this.
-- ---------------------------------------------------------------------------
alter table public.ai_calls drop constraint ai_calls_kind_check;
alter table public.ai_calls add constraint ai_calls_kind_check check (kind in (
  'tutor', 'title', 'lesson', 'revision', 'starting_check', 'moderation', 'mock_paper', 'mock_marking', 'teacher_tool'
));

create or replace function public.log_teacher_ai_call(
  p_model text,
  p_input integer,
  p_cache_read integer,
  p_cache_write integer,
  p_output integer,
  p_cost_usd numeric,
  p_duration_ms integer,
  p_ok boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'teacher') then
    raise exception 'not_allowed';
  end if;
  -- One call can't cost more than this; stops a forged value from skewing the totals.
  if p_cost_usd > 5 then
    raise exception 'invalid_cost';
  end if;
  insert into public.ai_calls (
    kind, model, input_tokens, cache_read_tokens, cache_write_tokens, output_tokens, cost_usd, duration_ms, outcome
  ) values (
    'teacher_tool', p_model, p_input, p_cache_read, p_cache_write, p_output, p_cost_usd, p_duration_ms,
    case when p_ok then 'ok' else 'failed' end
  );
end;
$$;
revoke all on function public.log_teacher_ai_call(text, integer, integer, integer, integer, numeric, integer, boolean)
  from public, anon;
grant execute on function public.log_teacher_ai_call(text, integer, integer, integer, integer, numeric, integer, boolean)
  to authenticated;
