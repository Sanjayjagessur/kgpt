-- Teacher app, Phase 0: classes with join codes, and class membership.
-- Teachers get no policies on student tables: rosters come from class_roster() only.

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  school_id uuid not null references public.schools (id),
  subject_id text not null references public.subjects (id),
  grade smallint not null check (grade between 7 and 13),
  name text not null check (char_length(name) between 1 and 60),
  join_code text not null unique check (join_code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$'),
  academic_year smallint not null check (academic_year between 2020 and 2100),
  archived_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.classes enable row level security;
create index classes_teacher_id_idx on public.classes (teacher_id);
create index classes_school_id_idx on public.classes (school_id);
create index classes_subject_id_idx on public.classes (subject_id);
create policy "teacher reads own classes" on public.classes for select to authenticated
  using ((select auth.uid()) = teacher_id);

create table public.class_members (
  class_id uuid not null references public.classes (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (class_id, student_id)
);
alter table public.class_members enable row level security;
create index class_members_student_id_idx on public.class_members (student_id);
create policy "student or class teacher reads membership" on public.class_members for select to authenticated
  using (
    (select auth.uid()) = student_id
    or exists (select 1 from public.classes c where c.id = class_id and c.teacher_id = (select auth.uid()))
  );

-- Uppercase, letters and digits only: "abcd-efgh" and " a b c d e f g h" both become "ABCDEFGH".
create or replace function private.normalize_join_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
$$;

create or replace function private.teacher_name(p_teacher_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select full_name from public.teacher_applications where user_id = p_teacher_id;
$$;
revoke all on function private.teacher_name(uuid) from public, anon, authenticated;

create or replace function public.create_class(
  p_name text,
  p_subject_id text,
  p_grade smallint,
  p_academic_year smallint
)
returns table (id uuid, join_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_school uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text;
  v_id uuid;
begin
  if not public.has_role('teacher') then
    raise exception 'not_allowed';
  end if;
  if char_length(v_name) not between 1 and 60
    or p_grade is null or p_grade not between 7 and 13
    or p_academic_year is null or p_academic_year not between 2020 and 2100 then
    raise exception 'invalid_input';
  end if;
  if not exists (
    select 1 from public.teacher_applications a
    where a.user_id = v_uid and a.status = 'approved' and p_subject_id = any (a.subjects)
  ) then
    raise exception 'subject_not_allowed';
  end if;
  select p.school_id into v_school from public.profiles p where p.id = v_uid;
  if v_school is null then
    raise exception 'invalid_state';
  end if;

  loop
    select string_agg(substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1), '')
      into v_code from generate_series(1, 8);
    begin
      insert into public.classes (teacher_id, school_id, subject_id, grade, name, join_code, academic_year)
      values (v_uid, v_school, p_subject_id, p_grade, v_name, v_code, p_academic_year)
      returning classes.id into v_id;
      exit;
    exception when unique_violation then
      -- Code collision: try another.
    end;
  end loop;

  perform private.audit('class.created', 'class', v_id);
  return query select v_id, v_code;
end;
$$;

create or replace function public.archive_class(p_class_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.classes set archived_at = coalesce(archived_at, now())
    where id = p_class_id and teacher_id = (select auth.uid());
  if not found then
    raise exception 'not_allowed';
  end if;
  perform private.audit('class.archived', 'class', p_class_id);
end;
$$;

-- An unknown code returns no rows (no error), so codes cannot be probed by error text.
create or replace function public.join_class(p_code text)
returns table (class_id uuid, class_name text, subject_id text, grade smallint, teacher_name text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_class public.classes;
begin
  if v_uid is null or not public.has_role('student') then
    raise exception 'not_student';
  end if;
  select * into v_class from public.classes c where c.join_code = private.normalize_join_code(p_code);
  if not found then
    return;
  end if;
  if v_class.archived_at is not null then
    raise exception 'class_archived';
  end if;
  insert into public.class_members (class_id, student_id) values (v_class.id, v_uid)
    on conflict do nothing;
  return query select v_class.id, v_class.name, v_class.subject_id, v_class.grade, private.teacher_name(v_class.teacher_id);
end;
$$;

create or replace function public.leave_class(p_class_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.class_members where class_id = p_class_id and student_id = (select auth.uid());
$$;

create or replace function public.remove_class_member(p_class_id uuid, p_student_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = (select auth.uid())) then
    raise exception 'not_allowed';
  end if;
  delete from public.class_members where class_id = p_class_id and student_id = p_student_id;
  perform private.audit('class.member_removed', 'class', p_class_id, jsonb_build_object('student_id', p_student_id));
end;
$$;

create or replace function public.class_roster(p_class_id uuid)
returns table (student_id uuid, display_name text, grade smallint, joined_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.classes where id = p_class_id and teacher_id = (select auth.uid())) then
    raise exception 'not_allowed';
  end if;
  return query
    select m.student_id, p.display_name, p.grade, m.joined_at
    from public.class_members m join public.profiles p on p.id = m.student_id
    where m.class_id = p_class_id
    order by p.display_name nulls last, m.joined_at;
end;
$$;

create or replace function public.my_classes()
returns table (class_id uuid, class_name text, subject_id text, grade smallint, teacher_name text, joined_at timestamptz, archived boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.name, c.subject_id, c.grade, private.teacher_name(c.teacher_id), m.joined_at, c.archived_at is not null
  from public.class_members m join public.classes c on c.id = m.class_id
  where m.student_id = (select auth.uid())
  order by c.archived_at is not null, m.joined_at desc;
$$;

revoke all on function public.create_class(text, text, smallint, smallint) from public, anon;
revoke all on function public.archive_class(uuid) from public, anon;
revoke all on function public.join_class(text) from public, anon;
revoke all on function public.leave_class(uuid) from public, anon;
revoke all on function public.remove_class_member(uuid, uuid) from public, anon;
revoke all on function public.class_roster(uuid) from public, anon;
revoke all on function public.my_classes() from public, anon;
grant execute on function public.create_class(text, text, smallint, smallint) to authenticated;
grant execute on function public.archive_class(uuid) to authenticated;
grant execute on function public.join_class(text) to authenticated;
grant execute on function public.leave_class(uuid) to authenticated;
grant execute on function public.remove_class_member(uuid, uuid) to authenticated;
grant execute on function public.class_roster(uuid) to authenticated;
grant execute on function public.my_classes() to authenticated;
