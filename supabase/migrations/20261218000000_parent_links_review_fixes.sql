-- Review fixes for parent reports (20261217000000).
-- 1. A teacher of an ended class no longer gets a student's report or parent link.
-- 2. A signed-in student cannot confirm as their own parent (keeps "Connected" and the Ministry count true).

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
      and c.archived_at is null
  );
$$;
revoke all on function private.teacher_has_student(uuid, uuid) from public, anon, authenticated;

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
  if v_link.student_id = (select auth.uid()) then
    raise exception 'not_allowed';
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
revoke all on function public.confirm_parent(text, text) from public;
grant execute on function public.confirm_parent(text, text) to anon, authenticated;
