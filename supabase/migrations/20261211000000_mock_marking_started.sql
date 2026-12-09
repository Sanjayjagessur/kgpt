-- When marking started, so an attempt whose marking request was stopped
-- (function time limit) can be recognised and handed back for marking again.
alter table public.mock_attempts add column marking_started_at timestamptz;
