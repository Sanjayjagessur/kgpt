-- Ministry dashboard, part 1: the data it needs that was not recorded before.
-- 1. ai_calls: one row per AI call (tokens, cost, timing, outcome). No user id, no content.
-- 2. lesson_views: one row per lesson opened, so busiest hours cover lessons too.
-- 3. usd_rates: the dollar-to-rupee rate, set by hand by the owner.
-- 4. profiles.school_status + set_student_school(): the school a student picks.
--
-- No policies on the three new tables: the service role writes them, and the
-- Ministry reads only aggregates through ministry_insights().

-- ---------------------------------------------------------------------------
-- AI calls
-- ---------------------------------------------------------------------------
create table public.ai_calls (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind text not null check (kind in (
    'tutor', 'title', 'lesson', 'revision', 'starting_check', 'moderation', 'mock_paper', 'mock_marking'
  )),
  model text not null check (char_length(model) between 1 and 80),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  cache_read_tokens integer not null default 0 check (cache_read_tokens >= 0),
  cache_write_tokens integer not null default 0 check (cache_write_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cost_usd numeric(12, 6) not null default 0 check (cost_usd >= 0),
  first_text_ms integer check (first_text_ms >= 0),
  duration_ms integer not null default 0 check (duration_ms >= 0),
  outcome text not null check (outcome in ('ok', 'failed', 'blocked', 'refused', 'cancelled'))
);
comment on table public.ai_calls is
  'No policies: service role writes, Ministry reads only aggregates via ministry_insights.';
create index ai_calls_created_at_idx on public.ai_calls (created_at);
alter table public.ai_calls enable row level security;

-- ---------------------------------------------------------------------------
-- Lesson views
-- ---------------------------------------------------------------------------
create table public.lesson_views (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  viewed_at timestamptz not null default now()
);
comment on table public.lesson_views is
  'No policies: service role writes, Ministry reads only aggregates via ministry_insights.';
create index lesson_views_viewed_at_idx on public.lesson_views (viewed_at);
create index lesson_views_user_id_idx on public.lesson_views (user_id);
create index lesson_views_lesson_id_idx on public.lesson_views (lesson_id);
alter table public.lesson_views enable row level security;

-- ---------------------------------------------------------------------------
-- Dollar-to-rupee rate (latest row is current)
-- ---------------------------------------------------------------------------
create table public.usd_rates (
  id bigint generated always as identity primary key,
  usd_to_mur numeric(10, 4) not null check (usd_to_mur > 0),
  set_at timestamptz not null default now()
);
comment on table public.usd_rates is
  'No policies: service role writes, Ministry reads only aggregates via ministry_insights.';
create index usd_rates_set_at_idx on public.usd_rates (set_at);
alter table public.usd_rates enable row level security;

-- ---------------------------------------------------------------------------
-- The school a student picks
-- ---------------------------------------------------------------------------
-- null = not asked yet. Teachers keep school_id (set on approval) with school_status null.
alter table public.profiles
  add column school_status text check (school_status in ('listed', 'not_listed', 'no_school'));
alter table public.profiles
  add constraint profiles_school_status_matches check (
    school_status is null
    or (school_status = 'listed' and school_id is not null)
    or (school_status in ('not_listed', 'no_school') and school_id is null)
  );

create or replace function public.set_student_school(p_school_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not public.has_role('student') then
    raise exception 'not_allowed';
  end if;
  if p_status = 'listed' then
    if p_school_id is null or not exists (select 1 from public.schools where id = p_school_id) then
      raise exception 'invalid_school';
    end if;
    update public.profiles set school_id = p_school_id, school_status = 'listed' where id = v_uid;
  elsif p_status in ('not_listed', 'no_school') then
    update public.profiles set school_id = null, school_status = p_status where id = v_uid;
  else
    raise exception 'invalid_school';
  end if;
end;
$$;
revoke all on function public.set_student_school(uuid, text) from public, anon;
grant execute on function public.set_student_school(uuid, text) to authenticated;
