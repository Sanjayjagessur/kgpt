-- Teacher app, Phase 0: national totals for the Ministry dashboard. Aggregates only, no names.
create or replace function public.ministry_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_week date := date_trunc('week', now())::date;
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
        where d.day >= v_week - 49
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
