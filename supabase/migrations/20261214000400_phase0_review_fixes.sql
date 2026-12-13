-- Teacher app, Phase 0 review fixes.
-- 1. A rejection is final: only "needs information" requests can be sent again.
-- 2. Ministry overview: weekly active counts only students who actually studied (seconds > 0),
--    in Mauritius weeks (study_days.day is a Mauritius date).

-- Submit (or resubmit after needs_info). A rejection is final. Returns the application id.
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
    if v_existing.status <> 'needs_info' then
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


-- Ministry overview: aggregates only, no names.
create or replace function public.ministry_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Weeks follow Mauritius dates, like study_days.day.
  v_week date := date_trunc('week', (now() at time zone 'Indian/Mauritius')::date)::date;
begin
  if not public.has_role('ministry_admin') then
    raise exception 'not_allowed';
  end if;
  return jsonb_build_object(
    'schools', jsonb_build_object(
      'real', (select count(*) from public.schools where not is_placeholder),
      'placeholder', (select count(*) from public.schools where is_placeholder)
    ),
    'teachers', (select count(*) from public.profiles where role = 'teacher'),
    'students', (select count(*) from public.profiles where role = 'student' and onboarded_at is not null),
    'classes', (select count(*) from public.classes where archived_at is null),
    'pendingApplications', (select count(*) from public.teacher_applications where status = 'pending'),
    'activeStudentsByWeek', (
      select jsonb_agg(jsonb_build_object('weekStart', to_char(w.week_start, 'YYYY-MM-DD'), 'count', coalesce(a.n, 0)) order by w.week_start)
      from generate_series(v_week - 49, v_week, interval '7 days') as w(week_start)
      left join (
        select date_trunc('week', d.day)::date as week_start, count(distinct d.user_id) as n
        from public.study_days d
        join public.profiles p on p.id = d.user_id and p.role = 'student'
        where d.day >= v_week - 49 and d.seconds > 0
        group by 1
      ) a on a.week_start = w.week_start::date
    ),
    'teachersSignedInLast7Days', (
      select count(*) from public.profiles p join auth.users u on u.id = p.id
      where p.role = 'teacher' and u.last_sign_in_at >= now() - interval '7 days'
    )
  );
end;
$$;
revoke all on function public.ministry_overview() from public, anon;
grant execute on function public.ministry_overview() to authenticated;
