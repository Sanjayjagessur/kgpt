# Ministry dashboard: usage and app health — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Ministry officers one long landing page showing app health (up, fast, AI cost in rupees), uptake by school, busiest hours and most-studied topics, for a chosen period, downloadable as a PDF.

**Architecture:** The student app (`site/`) starts recording three new things (one row per AI call with tokens and cost, one row per lesson view, the student's school) and gets health routes that UptimeRobot checks. One new `security definer` function, `ministry_insights(p_days)`, returns aggregates only to `ministry_admin`. The teacher app (`teacher/`) renders them on `/admin`, reads up-time from UptimeRobot's API server-side, and prints the page as a PDF.

**Tech Stack:** Next.js 16, Supabase Postgres (RLS, `security definer` functions), next-intl, Tailwind v4 + shadcn on Base UI, Playwright, UptimeRobot API v2.

**Spec:** `site/docs/superpowers/specs/2026-12-13-ministry-dashboard-design.md`

## Global Constraints

- Ministry staff see aggregates only: no student names, no per-student rows, never chat content.
- Any count based on fewer than 5 distinct students is returned as `null` and shown as "fewer than 5" (0 stays 0).
- AI-usage rows carry **no user id**.
- Every officer sees the whole country.
- Cost shown in Mauritian rupees: USD cost × the latest hand-set rate; the rate and its date are shown under the cost. No live feed.
- Health thresholds: up % over the period: green ≥ 99.5, amber ≥ 98, red < 98. Median tutor time to first text: green ≤ 3000 ms, amber ≤ 6000 ms, red > 6000 ms. Failed tutor replies: green ≤ 1%, amber ≤ 5%, red > 5%. Colours always come with words.
- A failed tutor reply = our error or the AI service's (exception, API error, timeout, empty reply). Safety blocks, usage-limit refusals and student-cancelled replies are separate outcomes, not failures.
- New data shows "recorded since <date>", never zeros pretending to be history.
- Student school picker stays off in production (`STUDENT_SCHOOL_PICKER_ENABLED` not `"true"`) until the Ministry's official school list replaces the placeholders; the privacy wording ships with or before it.
- Times are grouped in Mauritius time (`Indian/Mauritius`).
- Migrations only in `site/supabase/migrations`; ask the owner before `npx supabase db push` and before any `git push`. After pushing, regenerate `site/src/lib/supabase/generated.types.ts` and copy it to `teacher/src/lib/supabase/generated.types.ts`.
- No service role at runtime in `teacher/`. In `site/`, service-role writes stay in `src/server/**`.
- All UI text through next-intl in `en`, `fr`, `mfe` (Kreol flagged for native review). Mobile first at 360 px, touch targets ≥ 40 px, sentence case.
- After each task: `npm run lint`, `npm run typecheck`, `npm run build` in the repo touched, plus that task's tests. Commit with `git commit -F <file>` on a branch `feat/ministry-insights` in each repo (never directly on `main`). DB tests run with `--workers=1` (Supabase rate-limits sign-ins).

## Review Focus

1. **Empty period / brand-new data**: no AI calls or lesson views yet in the period → page shows "recorded since …" or "no activity yet", no `NaN`, no "Rs 0" pretending to be a month's cost. Test in Task 6 (`ministry_insights on an empty window`) and Task 8 (logic: `formatCost(null)`).
2. **Small groups leaking a student**: a school, hour or topic with 1–4 students must come back `null`, including the "school not given / not listed / no school" groups. Test in Task 6.
3. **UptimeRobot missing or failing** (no key, network error, monitor paused) → health strip says up-time checks are not available; the rest of the page still renders. Test in Task 7.
4. **AI logging must never break a student's reply**: an insert error in `recordAiCall` is swallowed and logged. Test in Task 2.
5. **No exchange rate set yet** → cost shown in USD with a note that no rupee rate is set, not Rs 0. Test in Task 8.

---

## File map

**site/** (student app, branch `feat/ministry-insights`)
- Create `supabase/migrations/20261215000000_ministry_insights_data.sql` — tables `ai_calls`, `lesson_views`, `usd_rates`; column `profiles.school_status`; function `set_student_school`.
- Create `supabase/migrations/20261215000100_ministry_insights_fn.sql` — function `ministry_insights(p_days int)`.
- Create `src/server/ai/pricing.ts` — USD prices per model, `costUsd()`.
- Create `src/server/ai/usage-log.ts` — `recordAiCall()`.
- Modify every Anthropic call site: `src/app/api/chat/route.ts`, `src/server/ai/{tutor,lesson-content,mock-exam,mock-marking,moderation,revision,starting-check}.ts`.
- Modify `src/server/progress-core.ts` — insert a `lesson_views` row in `recordLessonView`.
- Create `src/app/api/health/route.ts`, `src/app/api/health/tutor/route.ts`.
- Create `src/server/school-picker.ts`; modify onboarding (`src/app/(app)/onboarding/page.tsx`, `src/components/onboarding/onboarding-flow.tsx`, `src/server/actions/profile.ts`); create `src/app/(app)/school/page.tsx`; modify `src/server/session.ts`; modify `src/app/privacy/page.tsx` and `messages/*.json`.
- Tests: `tests/e2e/ai-usage-logic.spec.ts`, `tests/e2e/insights-db.spec.ts`, `tests/e2e/health.spec.ts`, `tests/e2e/school-picker.spec.ts`.

**teacher/** (Ministry app, branch `feat/ministry-insights`)
- Create `src/lib/insights.ts` — types + pure logic (periods, levels, rupees, peak hour).
- Create `src/server/uptime.ts` — UptimeRobot reader.
- Modify `src/app/admin/page.tsx`; create `src/components/admin/{period-picker,health-strip,schools-table,busy-hours-chart,topics-list,print-button}.tsx`.
- Create `src/app/admin/schools/page.tsx`; modify `src/components/admin/admin-nav.ts`.
- Modify `src/app/globals.css` (print styles), `messages/*.json`.
- Create `scripts/set-usd-rate.mts`.
- Tests: `tests/e2e/insights-logic.spec.ts`, `tests/e2e/uptime-logic.spec.ts`, modify `tests/e2e/admin-overview.spec.ts`.

---

### Task 1: New tables, school status and the student-school function (site)

**Files:**
- Create: `site/supabase/migrations/20261215000000_ministry_insights_data.sql`
- Test: `site/tests/e2e/insights-db.spec.ts` (written here, run in Task 6 after the push)

**Interfaces:**
- Produces (tables, all with RLS enabled):
  - `public.ai_calls(id bigint identity pk, created_at timestamptz default now(), kind text check in ('tutor','title','lesson','revision','starting_check','moderation','mock_paper','mock_marking'), model text, input_tokens int, cache_read_tokens int, cache_write_tokens int, output_tokens int, cost_usd numeric(12,6), first_text_ms int null, duration_ms int, outcome text check in ('ok','failed','blocked','refused','cancelled'))`. No user column. **No policies** (written by service role only; read only through `ministry_insights`). Index on `created_at`.
  - `public.lesson_views(id bigint identity pk, user_id uuid fk profiles on delete cascade, lesson_id uuid fk lessons on delete cascade, viewed_at timestamptz default now())`. **No policies.** Indexes on `viewed_at`, `user_id`, `lesson_id`.
  - `public.usd_rates(id bigint identity pk, usd_to_mur numeric(10,4) check > 0, set_at timestamptz default now())`. **No policies.** Latest row = current rate.
  - `profiles.school_status text null check in ('listed','not_listed','no_school')`. `null` = not asked yet. Constraint: `school_status = 'listed'` ⇔ `school_id is not null` for `role = 'student'` rows (teachers keep `school_id` with `school_status` null).
  - `public.set_student_school(p_school_id uuid, p_status text) returns void`, `security definer`, `set search_path = ''`: caller must be a `student`; `p_status = 'listed'` needs an existing school id; other statuses force `school_id = null`; raises `invalid_school` otherwise. Granted to `authenticated` only.

- [ ] **Step 1: Write the migration** with the tables, column, constraint, indexes, RLS enabled, and the function above. Comment each table: "No policies: service role writes, Ministry reads only aggregates via ministry_insights."
- [ ] **Step 2: Write the DB tests in `insights-db.spec.ts`** (same skip/serial setup as `teacher-db.spec.ts`):
  - `students cannot read ai_calls, lesson_views or usd_rates` — signed-in student `select` returns `[]` for each.
  - `set_student_school stores a listed school` — then the profile has that `school_id` and `school_status = 'listed'`.
  - `set_student_school with no_school clears school_id` — `school_id` null, status `'no_school'`.
  - `set_student_school rejects an unknown school id` — error message contains `invalid_school`.
  - `teachers cannot call set_student_school` — error.
- [ ] **Step 3: Commit** (`feat(db): ai_calls, lesson_views, usd_rates, student school status`). Do not push the migration yet; Task 6 pushes both migrations together after asking the owner.

### Task 2: Record every AI call with tokens and cost (site)

**Files:**
- Create: `site/src/server/ai/pricing.ts`, `site/src/server/ai/usage-log.ts`
- Modify: `site/src/app/api/chat/route.ts:196-235`, `site/src/server/ai/tutor.ts:128-150` (title), `lesson-content.ts:55`, `mock-exam.ts:154,215,263,311`, `mock-marking.ts:58`, `moderation.ts:39`, `revision.ts:116,217`, `starting-check.ts:50`
- Test: `site/tests/e2e/ai-usage-logic.spec.ts`

**Interfaces:**
- Produces:
  - `pricing.ts`: `export const PRICES_USD_PER_MTOK: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }>` with `"claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 }` and `"claude-haiku-4-5": { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 }` (check current published prices with the claude-api skill before committing; update if different). `export function costUsd(model: string, t: TokenCounts): number` — unknown model → `0` and a `console.warn`.
  - `export type TokenCounts = { input: number; cacheRead: number; cacheWrite: number; output: number }`.
  - `usage-log.ts` (`import "server-only"`): `export type AiCallKind = 'tutor'|'title'|'lesson'|'revision'|'starting_check'|'moderation'|'mock_paper'|'mock_marking'`; `export type AiOutcome = 'ok'|'failed'|'blocked'|'refused'|'cancelled'`; `export async function recordAiCall(e: { kind: AiCallKind; model: string; tokens: TokenCounts; firstTextMs?: number | null; durationMs: number; outcome: AiOutcome }): Promise<void>` — inserts with the admin client, computes `cost_usd` via `costUsd`, **never throws** (catches, `console.error("ai_call_log_failed", message)`).
  - `export function tokensFrom(usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null } | undefined): TokenCounts`.

- [ ] **Step 1: Write failing logic tests** (desktop-only, like `join-code-logic.spec.ts`):
  - `costUsd prices a sonnet call`: `costUsd("claude-sonnet-5", { input: 1_000_000, output: 100_000, cacheRead: 0, cacheWrite: 0 })` → `3` (2 + 1).
  - `costUsd counts cache reads and writes`: haiku, `{ input: 0, output: 0, cacheRead: 1_000_000, cacheWrite: 1_000_000 }` → `1.35`.
  - `costUsd of an unknown model is 0`.
  - `tokensFrom handles missing cache fields`: `tokensFrom({ input_tokens: 5, output_tokens: 7 })` → `{ input: 5, cacheRead: 0, cacheWrite: 0, output: 7 }`; `tokensFrom(undefined)` → all zeros.
  `pricing.ts` must not import `server-only` so the test can load it; `tokensFrom` lives in `pricing.ts` for the same reason.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/ai-usage-logic.spec.ts --project=desktop` → FAIL (module not found).
- [ ] **Step 3: Implement `pricing.ts` and `usage-log.ts`.**
- [ ] **Step 4: Run the test** → PASS.
- [ ] **Step 5: Wire the tutor route.** In `api/chat/route.ts` record `kind: 'tutor'`: start time before `messages.stream`; `firstTextMs` = time of the first `text_delta`; outcome: `'blocked'` if `guard.blocked`, `'refused'` if `stopReason === 'refusal'`, `'cancelled'` if `req.signal.aborted` or the stop came from the student, `'failed'` in the outer `catch` and when the reply is empty without abort, else `'ok'`. Keep the existing `tutor_usage` log line. Requests refused by `consumeAiQuota()` before calling the API are recorded with `outcome: 'refused'`, zero tokens, `durationMs: 0`, `model: MODELS.main`.
- [ ] **Step 6: Wire every other call site** with its kind (`title`, `lesson`, `revision`, `starting_check`, `moderation`, `mock_paper` for all four calls in `mock-exam.ts`, `mock_marking`): `'ok'` on success, `'failed'` in the catch (re-throw or return as the code does today). Use `finally`-free wrapping so behaviour is unchanged.
- [ ] **Step 7: Verify nothing else calls the API unrecorded:** `grep -rn "anthropic()" src --include=*.ts*` → every hit sits next to a `recordAiCall`.
- [ ] **Step 8: lint, typecheck, build, run `tests/e2e/chat.spec.ts`** → green (chat tests that need API credit stay skipped as today).
- [ ] **Step 9: Commit** (`feat(ai): record every AI call with tokens, cost and outcome`).

### Task 3: Record each lesson view (site)

**Files:** Modify `site/src/server/progress-core.ts:14-32`. Test: `site/tests/e2e/insights-db.spec.ts`.

**Interfaces:** Produces one `lesson_views` row per call of `recordLessonView(userId, lessonId)`.

- [ ] **Step 1: Add DB test** `opening a lesson adds a lesson_views row`: call the page flow used in `learning.spec.ts` (open a lesson as a test student), then with `adminClient()` count `lesson_views` for that user → `1`; open again → `2`.
- [ ] **Step 2: Insert the row** at the start of `recordLessonView` (admin client, ignore and `console.error` on error; must not block the existing progress writes).
- [ ] **Step 3: Commit** (`feat(progress): record each lesson view with its time`). The test runs in Task 6.

### Task 4: Health routes for UptimeRobot (site)

**Files:** Create `site/src/app/api/health/route.ts`, `site/src/app/api/health/tutor/route.ts`. Test: `site/tests/e2e/health.spec.ts`.

**Interfaces:**
- `GET /api/health` → `200 {"ok":true}` when `select id from subjects limit 1` (anon server client) succeeds within 5 s, else `503 {"ok":false}`. No error details in the body. `Cache-Control: no-store`. `export const dynamic = "force-dynamic"`.
- `GET /api/health/tutor` → `200 {"ok":true}` when `anthropic().models.list({ limit: 1 })` succeeds within 5 s (free: costs no tokens), else `503 {"ok":false}`. Neither route is behind auth: make sure `src/proxy.ts` lets `/api/health*` through without a session.

- [ ] **Step 1: Write tests**: `health returns ok when the database answers` (request `/api/health` → 200, body `{ ok: true }`, header `cache-control` contains `no-store`); `health/tutor answers 200 or 503 with no details` (status in `[200, 503]`, body keys exactly `["ok"]`); `health works signed out` (fresh request context, no cookies → not a redirect).
- [ ] **Step 2: Run** → FAIL (404).
- [ ] **Step 3: Implement both routes** and the proxy exception.
- [ ] **Step 4: Run** → PASS. lint, typecheck, build.
- [ ] **Step 5: Commit** (`feat(api): health routes for up-time checks`).

### Task 5: `ministry_insights` function (site)

**Files:** Create `site/supabase/migrations/20261215000100_ministry_insights_fn.sql`. Test: `site/tests/e2e/insights-db.spec.ts`.

**Interfaces:**
- `public.ministry_insights(p_days int) returns jsonb`, `stable security definer set search_path = ''`, raises `not_allowed` unless `has_role('ministry_admin')`; `p_days` must be one of `7, 30, 90` else raises `invalid_period`. Granted to `authenticated` only. Window = the last `p_days` Mauritius calendar days including today. Returns exactly this shape (the teacher app copies it as type `Insights` in Task 8):

```ts
type Insights = {
  period: { from: string; to: string };            // 'YYYY-MM-DD', Mauritius dates
  recordedSince: { aiCalls: string | null; lessonViews: string | null; studentSchools: string | null }; // earliest row date; studentSchools = earliest profile with school_status not null
  activeStudents: number;                          // distinct students with study_days.seconds > 0, a user chat message, or a lesson view in the window
  schoolsUsing: number;                            // schools with ≥ 1 active student (via profile school or class membership)
  schools: {
    group: "school" | "not_listed" | "no_school" | "not_given";
    id: string | null; name: string | null; zone: string | null;
    activeStudents: number | null;                 // null = 1–4
    teachers: number; classes: number;             // 0 for non-school groups
  }[];                                             // schools sorted by activeStudents desc (null last), then the three groups
  hours: { dow: number; hour: number; students: number | null }[]; // all 168 cells; dow 1=Mon … 7=Sun (ISO), hour 0–23; distinct active students with a user chat message or lesson view in that cell; null = 1–4
  topics: { unitId: string; subjectId: string; grade: number; title: { en?: string; fr?: string }; tutorReplies: number; lessonViews: number; students: number }[]; // top 10 by tutorReplies + lessonViews, only units with ≥ 5 distinct students
  struggling: { unitId: string; subjectId: string; grade: number; title: { en?: string; fr?: string }; averageScore: number; students: number }[]; // 5 lowest avg topic_mastery.score, ≥ 5 students, mastery updated in the window
  ai: {
    costUsdThisMonth: number; costUsdLastMonth: number;   // Mauritius calendar months, independent of the window
    activeStudentsThisMonth: number;
    tutorReplies: number;                                 // tutor calls in window, all outcomes
    medianFirstTextMs: number | null;                     // tutor, outcome 'ok', in window
    failedShare: number | null;                           // failed / (ok + failed), tutor, in window; null when 0 calls
    safetyBlocks: number;                                 // tutor 'blocked' in window
  };
  usdToMur: { rate: number; setAt: string } | null;
};
```

A student's school for grouping: `profiles.school_id` when `school_status = 'listed'`, else the school of any class they belong to, else their `school_status` group, else `not_given`. A student counts once per school.

- [ ] **Step 1: Add DB tests** to `insights-db.spec.ts`:
  - `students and teachers cannot call ministry_insights` → error `not_allowed`.
  - `ministry_insights rejects other periods` → `p_days: 14` → `invalid_period`.
  - `ministry_insights on an empty window` (admin): returns all keys; `hours.length === 168`; numbers are numbers, not null, except fields typed nullable.
  - `small schools are hidden`: create 3 students with a listed placeholder school and a lesson view each (admin client inserts) → that school's `activeStudents` is `null`; add 2 more → `5`.
  - `the not_given group is hidden under 5 too`: assert its `activeStudents` is `null` or ≥ 5, never 1–4.
  - `ai cost sums this month's calls`: admin inserts two `ai_calls` with `cost_usd` 0.5 and 0.25 now → `costUsdThisMonth` increases by `0.75` compared with the value read before.
  - `failedShare ignores blocked and cancelled`: insert tutor rows `ok, ok, ok, failed, blocked, cancelled` in an otherwise test-controlled way (compare before/after) → failed and ok counts move by 1 and 3.
  Clean up inserted `ai_calls`/`lesson_views` rows in `afterAll`.
- [ ] **Step 2: Write the function.**
- [ ] **Step 3: Commit** (`feat(db): ministry_insights aggregates for the Ministry dashboard`).

### Task 6: Push the migrations and run the DB tests (site, owner gate)

- [ ] **Step 1: Ask the owner** for OK to run `npx supabase db push` (two migrations: `20261215000000`, `20261215000100`; shared with the live student app; tables are new, the only change to an existing table is the nullable `profiles.school_status`).
- [ ] **Step 2: After OK:** `npx supabase db push`, then `npx supabase gen types typescript --linked > src/lib/supabase/generated.types.ts`, copy the file to `teacher/src/lib/supabase/generated.types.ts`.
- [ ] **Step 3: Run** `npx playwright test tests/e2e/insights-db.spec.ts --project=desktop --workers=1` → all PASS. Then lint, typecheck, build; commit the regenerated types in both repos (`chore: regenerate Supabase types`).

### Task 7: UptimeRobot reader (teacher)

**Files:** Create `teacher/src/server/uptime.ts`. Test: `teacher/tests/e2e/uptime-logic.spec.ts`.

**Interfaces:**
- `export type UptimeMonitor = { name: string; up: boolean | null; uptimePct: number | null }` (`up` null = paused/unknown).
- `export type Uptime = { available: true; site: UptimeMonitor; database: UptimeMonitor; tutor: UptimeMonitor } | { available: false }`.
- `export function parseMonitors(json: unknown, names: { site: string; database: string; tutor: string }): Uptime` — pure; reads UptimeRobot v2 `getMonitors` (`stat: "ok"`, `monitors[].friendly_name`, `status` 2 = up, 8/9 = down, 0 = paused, `custom_uptime_ratio` string); missing monitor or `stat !== "ok"` → `{ available: false }`.
- `export async function getUptime(days: 7 | 30 | 90): Promise<Uptime>` (`import "server-only"`): `POST https://api.uptimerobot.com/v2/getMonitors` with `api_key=UPTIMEROBOT_API_KEY`, `custom_uptime_ratios=<days>`, `format=json`; `next: { revalidate: 300 }`; 5 s timeout; no key or any error → `{ available: false }`. Monitor names from env `UPTIMEROBOT_SITE`, `UPTIMEROBOT_DATABASE`, `UPTIMEROBOT_TUTOR`, defaulting to `"myKPT site"`, `"myKPT database"`, `"myKPT tutor"`. Add all four keys (empty) to `teacher/.env.example`.

- [ ] **Step 1: Write failing tests** for `parseMonitors`: all three up with ratios `"99.912"` → `uptimePct` 99.912, `up` true; one `status: 9` → that monitor `up: false`; `stat: "fail"` → `{ available: false }`; a missing monitor name → `{ available: false }`; `status: 0` → `up: null`. Put `parseMonitors` in `src/lib/uptime-parse.ts` (no `server-only`) and re-export from `src/server/uptime.ts` so the test can import it.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** (`feat(admin): read up-time from UptimeRobot`).

### Task 8: Insights logic helpers (teacher)

**Files:** Create `teacher/src/lib/insights.ts`. Test: `teacher/tests/e2e/insights-logic.spec.ts`.

**Interfaces:**
- `export type Insights` — copied exactly from Task 5.
- `export type Period = 7 | 30 | 90`; `export function parsePeriod(value: string | string[] | undefined): Period` — default `30`; anything else → `30`.
- `export type Level = "good" | "warn" | "bad"`; `export function upLevel(pct: number): Level` (≥ 99.5 good, ≥ 98 warn); `export function speedLevel(ms: number): Level` (≤ 3000 good, ≤ 6000 warn); `export function failedLevel(share: number): Level` (≤ 0.01 good, ≤ 0.05 warn).
- `export function overallUp(u: Uptime): { level: Level; down: ("site" | "database" | "tutor")[] } | null` — null when `available: false`; any `up === false` → `bad` if site or database is down, `warn` if only tutor; else `upLevel` of the lowest `uptimePct`.
- `export function toRupees(usd: number, rate: { rate: number } | null): number | null` — null when rate null; rounded to whole rupees.
- `export function costPerStudent(usd: number, students: number): number | null` — null when students 0.
- `export function peakHours(hours: Insights["hours"]): { from: number; to: number } | null` — the hour (summed over all days, nulls as 0) with most students, `to = from + 1`; null when all 0.

- [ ] **Step 1: Write failing tests** for each: `parsePeriod("7")` → 7, `parsePeriod("14")` → 30, `parsePeriod(undefined)` → 30; `upLevel(99.5)` good, `upLevel(99.4)` warn, `upLevel(97.9)` bad; `speedLevel(3000)` good, `speedLevel(3001)` warn, `speedLevel(6001)` bad; `failedLevel(0.01)` good, `failedLevel(0.05)` warn, `failedLevel(0.051)` bad; `overallUp` with tutor down only → `{ level: "warn", down: ["tutor"] }`; `toRupees(10, { rate: 45.5 })` → 455; `toRupees(10, null)` → null; `costPerStudent(10, 0)` → null; `peakHours` with 19:00 highest → `{ from: 19, to: 20 }`; all zeros → null.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** (`feat(admin): insights helpers`).

### Task 9: The Ministry landing page (teacher)

**Files:** Modify `teacher/src/app/admin/page.tsx`; create `teacher/src/components/admin/{period-picker,health-strip,schools-table,busy-hours-chart,topics-list,print-button}.tsx`; modify `teacher/messages/{en,fr,mfe}.json` (`admin.overview.*`, `admin.insights.*`), `teacher/src/app/globals.css`. Test: modify `teacher/tests/e2e/admin-overview.spec.ts`.

**Interfaces:**
- Consumes `Insights`, `parsePeriod`, levels, `overallUp`, `toRupees`, `costPerStudent`, `peakHours` (Task 8); `getUptime` (Task 7); RPC `ministry_insights({ p_days })` (Task 5) alongside the existing `ministry_overview()`.
- Page reads `searchParams.period`. Order (layout A, one long page):
  1. Header + period picker (links `?period=7|30|90`, labels "Last 7 days" / "Last 30 days" / "Last 90 days") + `PrintButton` ("Download PDF").
  2. `HealthStrip`: **Up** (overall level word + "Up 99.8% of the last 30 days"; names the down part; "Up-time checks aren't set up yet" when unavailable), **Fast** (median seconds to first answer with one decimal + failed share %; "No tutor replies in this period" when null), **AI cost this month** (rupees, "Rs 6 per active student", "Last month Rs …"; when no rate: USD with "No rupee rate set yet"; small text "Rate Rs 45.50 per US$, set 12 Dec 2026"; "Recorded since …" when `recordedSince.aiCalls` is inside this month).
  3. Existing tiles (pending applications, teachers, teachers active, students, classes) plus **Active students** (period) and **Schools using myKPT**.
  4. `SchoolsTable`: top 10 rows with name, zone, active students ("fewer than 5" for null), teachers, classes; link "See all schools" → `/admin/schools?period=…`. While `recordedSince.studentSchools` is null, a note: "Students don't choose their school yet; until the official school list arrives, schools are counted from teachers' classes only."
  5. `BusyHoursChart`: bars for the 24 hours (summed over days) plus a 7×24 heat grid on ≥ 640 px; the peak in words ("Busiest: 19:00–20:00"); accessible table fallback (visually hidden) with the numbers.
  6. `TopicsList`: most-studied topics (title in the page locale, falling back to `en`; subject and grade) with bars; then "Where students struggle" with average score %. "Recorded since …" for lesson views.
  7. Existing weekly-active chart.
- `PrintButton` is a client component calling `window.print()`. Print CSS (`@media print`): hide nav, period picker and the button; add a header line "myKPT — Ministry report, <period>, made <date time>" (rendered in the page, `hidden print:block`); avoid breaking inside sections. (Builder's choice for "Download PDF": the browser's save-as-PDF, no PDF library.)

- [ ] **Step 1: Extend `admin-overview.spec.ts`** (test names and checks):
  - `shows the health strip, schools, busy hours and topics` — headings "App health", "Schools using myKPT most", "Busiest hours", "Most-studied topics", "Where students struggle" visible.
  - `period picker changes the period` — click "Last 7 days" → URL has `period=7`, the picker marks it current (`aria-current="page"`).
  - `up-time not set up shows a plain message` — test env has no `UPTIMEROBOT_API_KEY` → "Up-time checks aren't set up yet" visible.
  - `no rupee rate shows USD with a note` — with no `usd_rates` row in the test DB → "No rupee rate set yet" (skip if a rate exists).
  - `print hides navigation` — `page.emulateMedia({ media: "print" })` → nav hidden, report header visible.
  - existing axe check passes at 360 px and desktop.
- [ ] **Step 2: Run** → FAIL. **Step 3: Build the components and page**, all strings in en/fr/mfe. **Step 4: Run** → PASS; lint, typecheck, build.
- [ ] **Step 5: Screenshot** the page at 360 px and 1280 px, and the print emulation, and check them by eye.
- [ ] **Step 6: Commit** (`feat(admin): usage and health on the Ministry landing page`).

### Task 10: All-schools page and the rupee-rate script (teacher)

**Files:** Create `teacher/src/app/admin/schools/page.tsx`, `teacher/scripts/set-usd-rate.mts`; modify `teacher/src/components/admin/admin-nav.ts`, `messages/*.json`, `teacher/README.md`. Test: `teacher/tests/e2e/admin-overview.spec.ts`.

**Interfaces:**
- `/admin/schools?period=` — same `ministry_insights` call; every row of `schools`, grouped by zone (zone headings, schools by active students), then the three non-school groups; same "fewer than 5" rule; nav item "Schools".
- `node --env-file=.env.local scripts/set-usd-rate.mts <rate>` — inserts a `usd_rates` row with the service role; rejects non-numbers and values outside 10–200 with a usage message; prints "Rupee rate set: Rs <rate> per US$." Document it in the README next to `set-ministry-admin.mts`.

- [ ] **Step 1: Tests:** `all-schools page lists schools by zone` (a placeholder school's zone heading visible); `schools page is Ministry-only` (teacher → redirected away, like existing admin tests).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement page, nav item, script, README.** **Step 4: Run** → PASS; lint, typecheck, build.
- [ ] **Step 5: Commit** (`feat(admin): all-schools page and rupee rate script`).

### Task 11: Student school picker behind a switch, and privacy wording (site)

**Files:** Create `site/src/server/school-picker.ts`, `site/src/app/(app)/school/page.tsx`, `site/src/components/onboarding/school-step.tsx`; modify `site/src/components/onboarding/onboarding-flow.tsx`, `site/src/server/actions/profile.ts`, `site/src/server/session.ts:41`, `site/src/app/privacy/page.tsx`, `site/messages/{en,fr,mfe}.json`, `site/.env.example`. Test: `site/tests/e2e/school-picker.spec.ts`.

**Interfaces:**
- `school-picker.ts`: `export function schoolPickerEnabled(): boolean` → `process.env.STUDENT_SCHOOL_PICKER_ENABLED === "true"` (same pattern as `mock-exam/enabled.ts`).
- `profile.ts`: `export async function saveSchool(input: { schoolId: string | null; status: "listed" | "not_listed" | "no_school" }): Promise<{ ok: true } | { ok: false; error: "save" }>` → calls RPC `set_student_school`.
- `SchoolStep`: searchable list of `schools` (name + zone; type to filter; works at 360 px), plus two choices "My school isn't listed" and "I'm not at a school". A one-line reason under the heading: "The Ministry sees how many students use myKPT at each school, never who they are." Link to the privacy page.
- Onboarding shows `SchoolStep` as the last step only when `schoolPickerEnabled()`.
- `session.ts`: when enabled and the student's `school_status` is null, `requireStudent()` redirects to `/school` (existing students are asked once). `/school` renders `SchoolStep` alone and returns to `/today` after saving. No skip button.
- Privacy page: new section "Your school" (what: the school you choose; why: Ministry totals per school; who sees it: totals only for the Ministry, your teachers see it with your class; you can change it in your profile settings if added later — only state what exists). en/fr/mfe; mfe flagged for native review in the commit message.

- [ ] **Step 1: Tests** (skip when `STUDENT_SCHOOL_PICKER_ENABLED` isn't `"true"` in the test env; run them locally with it set):
  - `new student picks a school in onboarding` → after finishing, profile has `school_status 'listed'` (admin client).
  - `existing student without a school is sent to /school once` → after choosing "I'm not at a school", lands on `/today`; visiting `/today` again does not redirect.
  - `picker is hidden when the switch is off` — run with the env unset: onboarding has no school step.
  - `privacy page explains the school` — "Your school" heading visible (runs always).
  - axe check on `/school` at 360 px.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run with and without the switch** → PASS; lint, typecheck, build.
- [ ] **Step 5: Commit** (`feat(onboarding): student school picker behind STUDENT_SCHOOL_PICKER_ENABLED; privacy wording`).

### Task 12: Go-live (owner steps; ask before each)

- [ ] **Step 1:** Final whole-branch review of both repos.
- [ ] **Step 2: Ask the owner** to merge `feat/ministry-insights` into `main` and push `site` (deploys the student app: AI logging, lesson views, health routes; picker stays off). Then the same for `teacher`.
- [ ] **Step 3: Owner creates UptimeRobot** (free) with three HTTP monitors every 5 minutes, named exactly `myKPT site` (student site home URL), `myKPT database` (`<site>/api/health`), `myKPT tutor` (`<site>/api/health/tutor`), alert email to the owner; creates a **read-only** API key and adds `UPTIMEROBOT_API_KEY` to the `mykpt-teacher` Vercel project (production) and `teacher/.env.local`. Claude gives exact click steps, never asks for the key in chat.
- [ ] **Step 4: Owner sets the rupee rate:** `node --env-file=.env.local scripts/set-usd-rate.mts <today's rate>` in `teacher/`.
- [ ] **Step 5: Live check** of `/admin` on https://mykpt-teacher.vercel.app as the owner's Ministry account: health strip, period switch, PDF from the print dialog at 360 px and desktop.
- [ ] **Step 6: Later, when the Ministry's school list arrives** (separate request): replace placeholder schools, native review of the Kreol privacy text, then set `STUDENT_SCHOOL_PICKER_ENABLED=true` on the student app's Vercel project with the owner's OK.
- [ ] **Step 7:** Update the reliability memory: the health-route part of the reliability batch is done here; remaining are clearer sign-in errors and the function-region question.
