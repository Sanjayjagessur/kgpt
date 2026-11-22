-- Starting check: a short quiz at the start of each unit.

-- Shared check questions per unit and language. They include the correct answers,
-- so RLS is on with no policies: only the server (service role) can read or write.
create table public.unit_checks (
  unit_id uuid not null references public.units (id) on delete cascade,
  locale public.locale_code not null,
  content jsonb not null,
  model text not null,
  generated_at timestamptz not null default now(),
  primary key (unit_id, locale)
);
alter table public.unit_checks enable row level security;

-- One attempt per student per check. `questions` holds the correct answers, so
-- again no policies: all access goes through server code filtered by the student's id.
create table public.check_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  locale public.locale_code not null,
  questions jsonb not null,
  answers jsonb not null default '[]'::jsonb,
  result jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index check_attempts_user_unit_idx on public.check_attempts (user_id, unit_id, created_at desc);
create index check_attempts_unit_idx on public.check_attempts (unit_id);
alter table public.check_attempts enable row level security;
