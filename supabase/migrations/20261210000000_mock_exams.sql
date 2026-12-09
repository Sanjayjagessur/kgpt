-- Mock exams: full NCE-style papers written by the AI, sat on screen or on paper.
-- Design: docs/superpowers/specs/2026-12-09-mock-exam-design.md

-- One generated paper per attempt. `content` holds the mark scheme and model
-- answers, so RLS is on with no policies: only the server (service role) reads it.
create table public.mock_papers (
  id uuid primary key default gen_random_uuid(),
  subject_id text not null references public.subjects (id),
  grade smallint not null check (grade between 7 and 13),
  content jsonb not null,
  model text not null,
  created_at timestamptz not null default now()
);
create index mock_papers_subject_idx on public.mock_papers (subject_id);
alter table public.mock_papers enable row level security;

-- A student's attempt. Students may read their own rows (no answers are stored
-- here); every write goes through server code, so deadlines, marks and status
-- can't be set from the browser.
create table public.mock_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  paper_id uuid references public.mock_papers (id) on delete set null,
  mode text not null check (mode in ('screen', 'paper')),
  status text not null default 'writing'
    check (status in ('writing', 'ready', 'in_progress', 'submitted', 'marking', 'marked', 'failed', 'abandoned')),
  started_at timestamptz,
  deadline_at timestamptz,
  submitted_at timestamptz,
  answers jsonb not null default '{}'::jsonb,
  uploads jsonb not null default '[]'::jsonb,
  result jsonb,
  total smallint check (total between 0 and 100),
  grade smallint check (grade between 1 and 7),
  remark_used boolean not null default false,
  created_at timestamptz not null default now()
);
create index mock_attempts_user_created_idx on public.mock_attempts (user_id, created_at desc);
create index mock_attempts_paper_idx on public.mock_attempts (paper_id);
alter table public.mock_attempts enable row level security;

create policy "own rows read" on public.mock_attempts for select to authenticated
  using ((select auth.uid()) = user_id);
