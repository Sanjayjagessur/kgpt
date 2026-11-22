# Starting check, stage 1 (check and result) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every unit starts with a required short check; the student answers it, sees "Where you are" (already know / you'll learn / refresh first), and can retake it.

**Architecture:** The check's questions are generated once per unit and language and cached in a server-only table (same pattern as the revision quiz bank). A student's attempt snapshots the questions server-side; the browser only gets questions and options; marking is pure logic on the server. A gate function decides whether a unit's lessons are open, and it is enforced on the lesson page, the lesson content API and lesson completion.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Supabase (Postgres + RLS), `@anthropic-ai/sdk` structured output with zod, next-intl, Tailwind v4 + shadcn (Base UI), Playwright (+ axe).

**Spec:** `docs/superpowers/specs/2026-11-22-starting-check-learning-plan-design.md` (sections 2.1, 2.2, 2.3, 2.6 "Retake", 5, 6, 7). Stage 1 only: no plan, no tutor changes, no parents.

## Global Constraints

- Work on a branch `feat/starting-check`, not `main` (pushing `main` deploys production on Vercel).
- `npx supabase db push` applies to the **hosted** project the live site uses: ask the product owner before running it.
- Server-only code in `src/server/**` starting with `import "server-only"`; server actions use `"use server"`.
- Every new table has RLS enabled. Wrap `auth.uid()` as `(select auth.uid())`; index every FK and policy column.
- Scores and results are written server-side only, never trusted from the browser.
- All UI text through next-intl, keys added to `messages/en.json`, `fr.json` and `mfe.json` (Kreol needs native review).
- Mobile first: works at 360px; touch targets ≥ 40px (`h-10` buttons); axe WCAG 2.1 AA clean.
- Copy: sentence case, plain verbs, encouraging; never a score out of 100, a level or "below level" (spec 2.3, 7).
- Check size: at most **8** questions in total; at most **6** lesson questions (one per lesson; units with more than 6 lessons get combined questions) plus **2** earlier-skill questions (spec 2.2).
- Every question has 4 options plus "I don't know yet" (encoded as answer `-1`); no right/wrong feedback during the check.
- Retakes: refused when the student has **3** completed attempts on that unit in the last 24 hours (spec 2.6).
- Students with any `lesson_progress` row in a unit before taking a check are not blocked (gate `optional`, spec 2.1).
- Revision pages are not gated.
- Before each commit: `npm run lint`, `npm run typecheck`. At the end of the stage: `npm run build`, `npm test`, screenshots in `docs/screenshots/`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. On Windows PowerShell, write the message to a file and use `git commit -F <file>` (quotes in `-m` break).

## Review Focus

1. **Leaving mid-check:** a student who closes the tab after 3 answers and comes back resumes the same attempt with those answers kept (Task 4 test, Task 7 test).
2. **Deep links past the gate:** the continue card, bookmarks, the command menu and chat unit chips all link straight to lessons; the lesson page must redirect, the content API must refuse, `completeLesson` must refuse (Task 6 test).
3. **Correct answers reaching the browser:** neither `unit_checks` nor `check_attempts` is readable with the student's session, and the check page's HTML and action responses never contain `correctOption` (Task 2 test, Task 7 test).
4. **Submitting twice or with gaps:** a second submit returns the stored result without changing it; a submit with unanswered questions is refused (Task 4 test).
5. **Students already partway through a unit:** existing `lesson_progress` keeps lessons open, with an optional check card (Task 6 test).

---

### Task 1: Check logic (schema, validation, marking, gate)

**Files:**
- Create: `src/lib/starting-check.ts`
- Test: `tests/e2e/starting-check-logic.spec.ts` (pure logic, desktop project only, like `figures-logic.spec.ts`)

**Interfaces:**
- Produces:
  - `CHECK_MAX_QUESTIONS = 8`, `CHECK_MAX_LESSON_QUESTIONS = 6`, `CHECK_PREREQUISITES = 2`, `CHECK_RETAKES_PER_DAY = 3`, `DONT_KNOW = -1`
  - `CheckBankSchema` (zod): `{ questions: { question: string; options: string[]; correctOption: number; lessonPositions: number[]; prerequisite: string; explanation: string }[] }`. `lessonPositions` is empty and `prerequisite` non-empty for earlier-skill questions, the reverse for lesson questions. Field `.describe()` texts guide the model (Markdown, maths in `$...$`).
  - `type CheckBank`, `type CheckQuestion`
  - `type CheckAnswer = number` (0–3 or `DONT_KNOW`)
  - `type CheckResult = { lessons: { position: number; status: "known" | "learn" }[]; prerequisites: { skill: string; status: "ok" | "refresh" }[] }`
  - `validateCheckBank(bank: CheckBank, lessonCount: number): CheckBank | null`
  - `markCheck(questions: CheckQuestion[], answers: CheckAnswer[], lessonCount: number): CheckResult | null`
  - `type CheckGate = "open" | "required" | "optional"`
  - `checkGate(input: { hasCompletedCheck: boolean; hasLessonProgress: boolean }): CheckGate`
  - `checkMinutes(questionCount: number): number`
  - `shuffled<T>(items: T[]): T[]` (moved here from `src/server/actions/revision.ts`, which then imports it)

- [ ] **Step 1: Write the failing tests** in `tests/e2e/starting-check-logic.spec.ts` (skip unless `testInfo.project.name === "desktop"`):
  - `validateCheckBank keeps a valid bank`: 4 lessons, 4 lesson questions (positions `[1]`…`[4]`) + 2 prerequisite questions → returns the bank.
  - `validateCheckBank rejects`: (a) 9 questions; (b) 3 prerequisite questions; (c) a question with 3 options; (d) `correctOption` 4; (e) a lesson position 5 when `lessonCount` is 4; (f) lesson 3 not covered by any question; (g) a question with both `lessonPositions` and `prerequisite` set → each returns `null`.
  - `validateCheckBank allows combined questions`: 8 lessons, 6 lesson questions where two cover `[1,2]` and `[7,8]`, + 2 prerequisites → returns the bank.
  - `markCheck`: lessons 1–3, questions: L1 correct, L2 wrong, L3 `DONT_KNOW`, prereq "Rearranging formulas" correct, prereq "Fractions" wrong → `{ lessons: [{1,"known"},{2,"learn"},{3,"learn"}], prerequisites: [{"Rearranging formulas","ok"},{"Fractions","refresh"}] }`.
  - `markCheck combined`: a question covering `[1,2]` answered correctly and another covering `[2]` answered wrongly → lesson 1 `known`, lesson 2 `learn`.
  - `markCheck refuses gaps`: answers shorter than questions, or containing `5` → `null`.
  - `checkGate`: `(false,false)` → `"required"`; `(false,true)` → `"optional"`; `(true,*)` → `"open"`.
  - `checkMinutes`: `8` → `4`, `5` → `3`, `1` → `1`.

- [ ] **Step 2: Run to verify they fail**
  Run: `npx playwright test tests/e2e/starting-check-logic.spec.ts --project=desktop`
  Expected: FAIL (module `src/lib/starting-check` not found).

- [ ] **Step 3: Implement `src/lib/starting-check.ts`** with the interfaces above. Rules: a lesson is `known` only if every question whose `lessonPositions` includes it was answered with its `correctOption`; `DONT_KNOW` counts as wrong; `checkMinutes = Math.max(1, Math.ceil(n / 2))`. Move `shuffle` from `src/server/actions/revision.ts` here as `shuffled` and update that import. No `server-only` import (pure, shared with tests).

- [ ] **Step 4: Run to verify they pass**
  Run: `npx playwright test tests/e2e/starting-check-logic.spec.ts --project=desktop`
  Expected: all PASS.

- [ ] **Step 5: Lint, typecheck, commit** `feat(check): starting check schema, marking and gate logic`

---

### Task 2: Database tables

**Files:**
- Create: `supabase/migrations/20261122000000_starting_check.sql`
- Modify: `src/lib/supabase/generated.types.ts` (regenerated), `src/lib/supabase/database.types.ts` (row aliases)
- Modify: `tests/e2e/rls.spec.ts`
- Modify: `tests/e2e/helpers/supabase.ts`

**Interfaces:**
- Produces tables:
  - `public.unit_checks (unit_id uuid references units on delete cascade, locale locale_code, content jsonb, model text, generated_at timestamptz default now(), primary key (unit_id, locale))` — RLS enabled, **no policies** (service role only; comment in SQL says why: holds correct answers).
  - `public.check_attempts (id bigint identity pk, user_id uuid references profiles on delete cascade, unit_id uuid references units on delete cascade, locale locale_code, questions jsonb not null, answers jsonb not null default '[]', result jsonb, created_at timestamptz default now(), completed_at timestamptz)` — RLS enabled, **no policies** (questions hold correct answers; all access through server code filtered by the student's id). Indexes: `(user_id, unit_id, created_at desc)`, `(unit_id)`.
- Produces in `database.types.ts`: `export type UnitCheckRow = Row<"unit_checks">; export type CheckAttemptRow = Row<"check_attempts">;`
- Produces test helper in `tests/e2e/helpers/supabase.ts`: `passStartingCheck(studentId: string, unitId: string): Promise<void>` — inserts a completed `check_attempts` row (`questions: []`, `answers: []`, `result: { lessons: [], prerequisites: [] }`, `completed_at: now`) with the admin client.

- [ ] **Step 1: Write the failing RLS test** in `tests/e2e/rls.spec.ts`: `starting check tables are not readable by students` — as a signed-in test student (existing pattern in that file), `select` from `unit_checks` and from `check_attempts` (after `passStartingCheck` inserted a row for that student) both return `[]`.
- [ ] **Step 2: Run it**: `npx playwright test tests/e2e/rls.spec.ts -g "starting check" --project=desktop` → FAIL (relation does not exist).
- [ ] **Step 3: Write the migration** as specified above. Ask the product owner, then run `npx supabase db push`, then `npx supabase gen types typescript --linked > src/lib/supabase/generated.types.ts`, then add the two row aliases.
- [ ] **Step 4: Run the test again** → PASS.
- [ ] **Step 5: Lint, typecheck, commit** `feat(check): unit_checks and check_attempts tables (server-only)`

---

### Task 3: Generating a unit's check

**Files:**
- Create: `src/server/ai/prompts/check.ts`
- Create: `src/server/ai/starting-check.ts`
- Create: `src/app/api/units/[unitId]/check/route.ts`
- Modify: `src/server/ai/revision.ts` (export `unitContext`)

**Interfaces:**
- Consumes: `CheckBankSchema`, `validateCheckBank`, `CHECK_*` from Task 1; `unit_checks` from Task 2; `unitContext(admin, unitId, locale)` from `src/server/ai/revision.ts` (now exported; returns subject, grade, stage, unit title/summary and lessons with objectives and key points).
- Produces:
  - `CHECK_SYSTEM: string` and `checkPrompt(input: Awaited<ReturnType<typeof unitContext>> & { locale: "en" | "fr" | "mfe" }): string` in `prompts/check.ts`.
  - `getUnitCheck(unitId: string, locale: LocaleCode): Promise<CheckBank | null>` (admin client; returns null unless the row parses with `CheckBankSchema`).
  - `ensureUnitCheck(unitId: string, locale: LocaleCode): Promise<void>` (in-flight de-duplication map, like `ensureRevisionContent`; throws `CheckGenerationError` when the model refuses or `validateCheckBank` returns null).
  - `POST /api/units/[unitId]/check` → `{ ok: true }` | 401 | 404 | 402 `PLAN_REQUIRED` | 429 `rate_limited` | 502 `generation_failed`.

- [ ] **Step 1: Write `CHECK_SYSTEM` and `checkPrompt`.** The prompt must pin: one question per lesson for at most 6 lessons (with more lessons, combine neighbouring lessons and list every position covered), exactly 2 earlier-skill questions on skills from earlier grades the unit depends on (short plain `prerequisite` name, e.g. "Rearranging formulas"), 4 plausible options with misconceptions as distractors, one correct option, varied correct positions, questions answerable in under 30 seconds, pitched at the stated grade, written in the requested language, LaTeX for maths, and the age/culture rules from `LESSON_SYSTEM`. Lesson positions are given in the prompt as `Lesson 1: <title> — objectives…`.
- [ ] **Step 2: Implement `getUnitCheck` and `ensureUnitCheck`** using `anthropic().messages.parse` with `MODELS.main`, `max_tokens: 8000`, `output_config: { effort: "medium", format: zodOutputFormat(CheckBankSchema) }`, system prompt cached (`cache_control: ephemeral`), then `validateCheckBank(bank, lessons.length)` before upserting `{ unit_id, locale, content, model }` with `onConflict: "unit_id,locale"`.
- [ ] **Step 3: Implement the route**, copying the guard order of `src/app/api/revision/[unitId]/[kind]/route.ts` (uuid check → student → unit with `grade === student.profile.grade` → locale via `revisionLocale(student, unit.subject_id)` → cached? → `hasAiAccess` → `consumeAiQuota` → generate). `export const maxDuration = 180`.
- [ ] **Step 4: Verify by hand** with the running dev server: sign in as a Grade 10 test student, `fetch('/api/units/7899c924-4998-5184-bbda-1a63f3c18c3b/check', { method: 'POST' })` from the browser console → `{ ok: true }`; then in Supabase, `unit_checks` has one `en` row for that unit with ≤ 8 questions. (This one generation is reused by every later test run.)
- [ ] **Step 5: Lint, typecheck, commit** `feat(check): generate and cache a unit's starting check`

---

### Task 4: Check state and server actions

**Files:**
- Create: `src/server/starting-check.ts`
- Create: `src/server/actions/check.ts`
- Test: `tests/e2e/starting-check.spec.ts` (new; Task 7 adds UI tests to it)

**Interfaces:**
- Consumes: Task 1 logic; Task 2 tables; `getUnitCheck` from Task 3; `revisionLocale`; `getUnitWithLessons` (lesson positions and ids).
- Produces (`src/server/starting-check.ts`, `server-only`, reads with the admin client always filtered by `user_id`):
  - `type CheckState = { gate: CheckGate; latest: { attemptId: number; completedAt: string; result: CheckResult } | null; unfinishedAttemptId: number | null; completedToday: number }`
  - `getCheckState(studentId: string, unitId: string): Promise<CheckState>` — wrapped in React `cache()`; `hasLessonProgress` = any `lesson_progress` row for a lesson of the unit; `completedToday` = completed attempts in the last 24 hours.
- Produces (`src/server/actions/check.ts`, `"use server"`):
  - `startCheck(input: { unitId: string; retake?: boolean }): Promise<{ ok: true; attemptId: number; questions: { question: string; options: string[] }[]; answers: (CheckAnswer | null)[] } | { ok: false; error: "not_found" | "not_ready" | "retake_limit" }>` — resumes the unfinished attempt if there is one (unless `retake`); otherwise snapshots `shuffled(bank.questions)` into a new attempt. Retake refused when `completedToday >= CHECK_RETAKES_PER_DAY`.
  - `saveCheckAnswer(input: { attemptId: number; index: number; answer: CheckAnswer }): Promise<{ ok: boolean }>` — only on the student's own unfinished attempt; stores answers as a full array (nulls for unanswered).
  - `submitCheck(input: { attemptId: number }): Promise<{ ok: true; result: CheckResult } | { ok: false; error: "incomplete" | "not_found" }>` — marks with `markCheck`; an already-completed attempt returns its stored `result` unchanged.

- [ ] **Step 1: Write the failing tests** in `tests/e2e/starting-check.spec.ts` (same setup as `revision.spec.ts`: test student, Grade 10 Maths, `UNIT = "7899c924-4998-5184-bbda-1a63f3c18c3b"`). These drive the UI added in Task 5, so write them against these labels now:
  - `resumes an unfinished check`: open `/learn/mathematics/${UNIT}/check`, answer the first 3 questions, reload → "Question 4 of N" is shown and going back shows answer 1 still selected.
  - `submitting twice keeps the first result`: answer every question, then double-click "See where you are" → the admin client finds exactly one completed attempt for the unit, and its `result` and `completed_at` are the same before and after a page reload.
  - `an incomplete check cannot be submitted`: the "See where you are" button is disabled until every question has an answer (including "I don't know yet").
  - `retakes are limited`: insert 3 completed attempts for the unit with `created_at` now (admin) → the retake button is disabled with the text "You can retake this check again tomorrow".
- [ ] **Step 2: Run them** → FAIL (no page).
- [ ] **Step 3: Implement** `src/server/starting-check.ts` and `src/server/actions/check.ts` as specified.
- [ ] **Step 4: Lint, typecheck** (tests pass after Task 5).
- [ ] **Step 5: Commit** `feat(check): check state, start/resume, answers and marking`

---

### Task 5: Check page and "Where you are" result

**Files:**
- Create: `src/app/(app)/(shell)/learn/[subject]/[unitId]/check/page.tsx`
- Create: `src/components/learning/check-runner.tsx` (client)
- Create: `src/components/learning/check-result.tsx` (server-renderable, also used on the unit page in Task 6)
- Modify: `messages/en.json`, `messages/fr.json`, `messages/mfe.json` (new `check` namespace)

**Interfaces:**
- Consumes: Task 3 `getUnitCheck` (to show `ContentPreparing` with `endpoint=/api/units/${unit.id}/check` when null); Task 4 actions and `getCheckState`.
- Produces: `<CheckResult result={CheckResult} lessons={{ position: number; id: string; title: string; href: string }[]} canRetake={boolean} checkHref={string} variant="full" | "compact" />` (`canRetake = state.completedToday < CHECK_RETAKES_PER_DAY`).
- Note: the spec's AI-written sentence on the result (2.3) comes with the plan in stage 2; stage 1 uses the rule-based lead sentences below.

- [ ] **Step 1: Page.** Same `load()` checks as the unit page (uuid, `requireStudent`, `getUnitWithLessons`, subject and grade match). If the latest attempt is completed and no `?retake=1`, show `<CheckResult variant="full">`; otherwise `<CheckRunner unitId retake={…} />`. Heading: unit title; breadcrumbs as on the unit page plus "Starting check".
- [ ] **Step 2: `CheckRunner`.** Calls `startCheck` on mount. Intro screen first (only when no answers yet): title "Before you start: a quick check", body "{count} questions, about {minutes} minutes. It's not a test. It shows what you already know, so your plan skips what you don't need.", tip "If you haven't learnt it, choose 'I don't know yet'. Guessing makes your plan worse.", button "Start the check". Then one question per screen: progress text "Question {n} of {total}", 4 options plus "I don't know yet" as a radio group (`role="radiogroup"`, labelled by the question), "Back" and "Next" buttons, the last screen's button "See where you are" (disabled until every answer is set). Each answer is saved with `saveCheckAnswer` as it's chosen. Markdown + KaTeX through the existing `Markdown` component. No correctness feedback. On submit, `router.refresh()` to show the result.
- [ ] **Step 3: `CheckResult`.** Three titled groups, each omitted when empty: "You already know" (lesson titles, note "You can do a quick check to skip these" — stage 2 wires the quick check, for now plain text), "You'll learn" (lesson titles linking to the lessons), "Refresh first" (prerequisite skill names, note "These will make the unit easier."). Lead sentence by rule: all known → "You already know a lot of this unit. Nice!"; some known → "You already know {count} of the {total} lessons."; none known → "Everything here is new to you, so we'll take it step by step." Primary button "Start learning" → first `learn` lesson (or lesson 1 if all known). Secondary: "Retake the check" → `?retake=1`, disabled with "You can retake this check again tomorrow" when `canRetake` is false. `compact` variant: same groups as counts with a "See details" link to the check page. No percentages anywhere.
- [ ] **Step 4: Add all strings** to the three message files (English as above; French translated; Kreol marked for native review in the commit message).
- [ ] **Step 5: Run Task 4's tests**: `npx playwright test tests/e2e/starting-check.spec.ts` → PASS on `mobile-360` and `desktop`.
- [ ] **Step 6: Lint, typecheck, commit** `feat(check): check runner and Where you are result`

---

### Task 6: The gate (unit page, lesson page, lesson API, completion)

**Files:**
- Modify: `src/app/(app)/(shell)/learn/[subject]/[unitId]/page.tsx`
- Modify: `src/app/(app)/(shell)/learn/[subject]/[unitId]/[lessonId]/page.tsx`
- Modify: `src/app/api/lessons/[lessonId]/content/route.ts`
- Modify: `src/server/actions/progress.ts` (`completeLesson`)
- Modify: `tests/e2e/learning.spec.ts`, `tests/e2e/progress-notes.spec.ts`, `tests/e2e/audit.spec.ts` (call `passStartingCheck(student.id, UNIT)` after onboarding wherever a test opens a lesson of `UNIT`)
- Test: `tests/e2e/starting-check.spec.ts`

**Interfaces:**
- Consumes: `getCheckState` (Task 4), `CheckResult` component (Task 5), `passStartingCheck` (Task 2).

- [ ] **Step 1: Write the failing tests** in `tests/e2e/starting-check.spec.ts`:
  - `a new unit asks for the check first`: on `/learn/mathematics/${UNIT}` the card "Before you start: a quick check" with link "Start the check" is shown, there is no "Start" link, and each lesson in the list is shown locked (not a link; has the text "Locked until you take the check" for screen readers).
  - `lesson links are blocked until the check is done`: `page.goto(LESSON_URL)` redirects to the unit page; `POST /api/lessons/${LESSON}/content` (via `page.request`) returns 403 `{ error: "check_required" }`.
  - `students already partway through are not blocked`: insert a `lesson_progress` row for lesson 1 (admin) → the lesson opens, and the unit page shows "Take the check to get your plan" as an optional card with the lesson list unlocked.
  - `after the check, the unit shows where you are`: `passStartingCheck` with a result `{ lessons: [{position:1,status:"known"}, …rest "learn"], prerequisites: [] }` → unit page shows the compact result card and an open lesson list.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Unit page: `gate === "required"` → check card + locked list; `"optional"` → optional card + normal list; `"open"` → `<CheckResult variant="compact">` above the normal list. Lesson page: `if (gate === "required") redirect(unitHref)` before `recordLessonView`. Content route: after the lesson lookup, `getCheckState(student.id, unitId)`, return `403 { error: "check_required" }` when required (needs `units(id, subject_id)` in the select). `completeLesson`: return `{ ok: false }` when required.
- [ ] **Step 4: Update existing specs** with `passStartingCheck`, then run the whole suite: `npm test` → all PASS on both projects.
- [ ] **Step 5: Lint, typecheck, commit** `feat(check): require the starting check before a unit's lessons`

---

### Task 7: End-to-end flow, accessibility and screenshots

**Files:**
- Modify: `tests/e2e/starting-check.spec.ts`
- Create: `docs/screenshots/check-intro-mobile.png`, `check-question-mobile.png`, `check-result-mobile.png`, `check-result-desktop.png`, `unit-locked-mobile.png`

- [ ] **Step 1: Write the tests:**
  - `take the check and see where you are`: unit page → "Start the check" → intro → answer every question (choose option 1 for odd, "I don't know yet" for even) → "See where you are" → heading "Where you are" visible; at least one of the groups shown; the page HTML (`await page.content()`) does not contain `correctOption`; axe has no violations on the intro, a question and the result.
  - `retake gives the questions in a new attempt`: after completing, "Retake the check" → intro again; admin shows 2 attempts for the unit, the newer unfinished.
  - `works at 360px`: on `mobile-360`, no horizontal scroll on the question screen (`document.documentElement.scrollWidth <= 360`).
- [ ] **Step 2: Run** `npx playwright test tests/e2e/starting-check.spec.ts` → PASS on both projects.
- [ ] **Step 3: Full verification:** `npm run lint`, `npm run typecheck`, `npm run build`, `npm test` → all succeed.
- [ ] **Step 4: Take the screenshots** listed above with Playwright and save them in `docs/screenshots/`.
- [ ] **Step 5: Commit** `test(check): end-to-end check flow, accessibility and screenshots`; then stop and report to the product owner before merging to `main`.
