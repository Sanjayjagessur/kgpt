-- Teacher app, Phase 0: schools, audit log and teacher applications.
-- Every privileged write goes through a security definer function that checks the caller's role.
-- Browsers never write these tables directly (no insert/update/delete policies).

-- ---------------------------------------------------------------------------
-- Role helper
-- ---------------------------------------------------------------------------
create or replace function public.has_role(r public.user_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = r
  );
$$;
revoke all on function public.has_role(public.user_role) from public, anon;
grant execute on function public.has_role(public.user_role) to authenticated;

-- ---------------------------------------------------------------------------
-- Schools (placeholder test schools until the Ministry supplies the official list)
-- ---------------------------------------------------------------------------
create table public.schools (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  zone text not null check (char_length(zone) between 1 and 60),
  school_type text not null check (char_length(school_type) between 1 and 60),
  is_placeholder boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.schools enable row level security;
create policy "schools readable" on public.schools for select to authenticated using (true);

insert into public.schools (name, zone, school_type, is_placeholder) values
  ('Test School A', 'Zone 1', 'State secondary', true),
  ('Test School B', 'Zone 1', 'Private secondary', true),
  ('Test School C', 'Zone 2', 'State secondary', true),
  ('Test School D', 'Zone 3', 'Private secondary', true),
  ('Test School E', 'Zone 4', 'State secondary', true),
  ('Test School F', 'Zone 4', 'Private secondary', true);

-- profiles.school_id was reserved for this; link it now.
alter table public.profiles
  add constraint profiles_school_id_fkey foreign key (school_id) references public.schools (id) on delete set null;
create index if not exists profiles_school_id_idx on public.profiles (school_id);

-- ---------------------------------------------------------------------------
-- Audit log (written only inside definer functions; Ministry staff can read)
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  target_type text not null,
  target_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.audit_log enable row level security;
create index audit_log_actor_id_idx on public.audit_log (actor_id);
create index audit_log_target_id_idx on public.audit_log (target_id);
create policy "ministry reads audit log" on public.audit_log for select to authenticated
  using ((select public.has_role('ministry_admin')));

create or replace function private.audit(p_action text, p_target_type text, p_target_id uuid, p_details jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values ((select auth.uid()), p_action, p_target_type, p_target_id, coalesce(p_details, '{}'::jsonb));
$$;
revoke all on function private.audit(text, text, uuid, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Teacher applications
-- ---------------------------------------------------------------------------
create type public.application_status as enum ('pending', 'needs_info', 'approved', 'rejected');

create table public.teacher_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 80),
  school_id uuid not null references public.schools (id),
  subjects text[] not null check (cardinality(subjects) >= 1),
  staff_number text check (char_length(staff_number) <= 40),
  note text check (char_length(note) <= 500),
  status public.application_status not null default 'pending',
  decision_reason text check (char_length(decision_reason) <= 500),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger teacher_applications_updated_at before update on public.teacher_applications
  for each row execute function private.set_updated_at();
alter table public.teacher_applications enable row level security;
create index teacher_applications_status_idx on public.teacher_applications (status);
create index teacher_applications_school_id_idx on public.teacher_applications (school_id);
create index teacher_applications_decided_by_idx on public.teacher_applications (decided_by);
create policy "own or ministry reads applications" on public.teacher_applications for select to authenticated
  using ((select auth.uid()) = user_id or (select public.has_role('ministry_admin')));

-- Submit (or resubmit after needs_info / rejected). Returns the application id.
create or replace function public.submit_teacher_application(
  p_full_name text,
  p_school_id uuid,
  p_subjects text[],
  p_staff_number text,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(coalesce(p_full_name, ''));
  v_staff text := nullif(btrim(coalesce(p_staff_number, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_existing public.teacher_applications;
  v_id uuid;
begin
  if v_uid is null or not public.has_role('student') then
    raise exception 'not_allowed';
  end if;
  if char_length(v_name) not between 2 and 80
    or coalesce(cardinality(p_subjects), 0) < 1
    or array_position(p_subjects, null) is not null
    or exists (select 1 from unnest(p_subjects) s where s not in (select id from public.subjects))
    or not exists (select 1 from public.schools where id = p_school_id)
    or char_length(coalesce(v_staff, '')) > 40
    or char_length(coalesce(v_note, '')) > 500 then
    raise exception 'invalid_input';
  end if;

  select * into v_existing from public.teacher_applications where user_id = v_uid for update;
  if found then
    if v_existing.status not in ('needs_info', 'rejected') then
      raise exception 'invalid_state';
    end if;
    update public.teacher_applications
      set full_name = v_name, school_id = p_school_id,
          subjects = (select array_agg(distinct s order by s) from unnest(p_subjects) s),
          staff_number = v_staff, note = v_note,
          status = 'pending', decision_reason = null, decided_by = null, decided_at = null
      where id = v_existing.id;
    v_id := v_existing.id;
  else
    insert into public.teacher_applications (user_id, full_name, school_id, subjects, staff_number, note)
    values (v_uid, v_name, p_school_id, (select array_agg(distinct s order by s) from unnest(p_subjects) s), v_staff, v_note)
    returning id into v_id;
  end if;

  perform private.audit('application.submitted', 'teacher_application', v_id);
  return v_id;
end;
$$;

-- Ministry decision. Only a pending application can be decided, so the second of two
-- simultaneous decisions fails instead of overwriting the first.
create or replace function public.decide_teacher_application(
  p_application_id uuid,
  p_decision public.application_status,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_app public.teacher_applications;
begin
  if not public.has_role('ministry_admin') then
    raise exception 'not_allowed';
  end if;
  if p_decision is null or p_decision not in ('approved', 'needs_info', 'rejected') then
    raise exception 'invalid_input';
  end if;
  if p_decision in ('needs_info', 'rejected') and v_reason is null then
    raise exception 'reason_required';
  end if;
  if char_length(coalesce(v_reason, '')) > 500 then
    raise exception 'invalid_input';
  end if;

  update public.teacher_applications
    set status = p_decision, decision_reason = v_reason,
        decided_by = (select auth.uid()), decided_at = now()
    where id = p_application_id and status = 'pending'
    returning * into v_app;
  if not found then
    raise exception 'invalid_state';
  end if;

  if p_decision = 'approved' then
    update public.profiles set role = 'teacher', school_id = v_app.school_id where id = v_app.user_id;
  end if;

  perform private.audit('application.decided', 'teacher_application', v_app.id,
    jsonb_build_object('decision', p_decision, 'reason', v_reason));
end;
$$;

revoke all on function public.submit_teacher_application(text, uuid, text[], text, text) from public, anon;
revoke all on function public.decide_teacher_application(uuid, public.application_status, text) from public, anon;
grant execute on function public.submit_teacher_application(text, uuid, text[], text, text) to authenticated;
grant execute on function public.decide_teacher_application(uuid, public.application_status, text) to authenticated;
