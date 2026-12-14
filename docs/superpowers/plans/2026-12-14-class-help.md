# Who Needs Help Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show teachers which students struggle on which unit (latest check or quiz below 50% in 30 days), the answers behind it, and let them assign practice that appears at the top of the student's Today page.

**Architecture:** One migration adds `practice_assignments`, a quiz-completion trigger and security definer functions: the teacher app reads raw latest attempts through `class_recent_attempts` and computes struggles in a pure TypeScript module; assignment and student reads also go through definer functions. The student app records each question's bank position and locale on new attempts and shows assigned practice in the Today plan, linking to the existing unit quiz.

**Tech Stack:** Next.js 16, Supabase Postgres (security definer, `search_path ''`), next-intl, Playwright (+axe).

**Spec:** `docs/superpowers/specs/2026-12-14-class-help-design.md`

## Global Constraints

- Struggling = the student's latest completed attempt (starting check or quiz, whichever finished last) on a unit of the class's subject and grade, completed in the last 30 days, scoring below 50%. Check score = right answers / questions; "don't know" (-1) and missing answers are wrong.
- Teacher app never uses the Supabase service role at runtime; every teacher read and write goes through a security definer function that checks `classes.teacher_id = auth.uid()` and `archived_at is null`.
- Ended classes show no struggling section and no assign buttons.
- Tutor chats are never shown to teachers.
- Pending practice older than 14 days is hidden from the student's Today page; the teacher still sees it as not done.
- All UI text through next-intl in en, fr, mfe (Kreol needs native review). Teacher app files are CRLF; restore CRLF after prettier.
- Mobile first at 360 px; axe passes; no sideways page scroll.
- Quiz-answer gap is NOT closed (owner decision 2026-12-14): leave the `quiz_attempts` "own rows read" policy alone.
- Ask the owner before every `npx supabase db push` and every `git push`. Work on branch `feat/class-help` in both repos.
- Database tests run with `--workers=1`. Throwaway test accounts only, deleted after.

## Review Focus

1. A class with members but no completed attempts, or no members, shows the empty state and does not error (Task 5 test).
2. Old or odd stored rows (no `bankIndex`, `answers` shorter than `questions`, null entries) score without crashing; missing answers count as wrong (Task 4 test).
3. One quiz completion closes pending assignments for that unit from every class, and a quiz completed before an assignment was made does not close it (Task 1 test).
4. A student removed from a class disappears from that class's results and their practice from that class leaves their Today page (Task 1 test).
5. Question text containing HTML or Markdown is shown as plain text on the teacher pages, never injected (Task 6 test).

---

### Task 1: Database: assignments, trigger and functions

**Files:**
- Create: `site/supabase/migrations/20261219000000_class_help.sql`
- Modify: `site/src/lib/supabase/generated.types.ts` (regenerate), copy to `teacher/src/lib/supabase/generated.types.ts`
- Modify: `site/.gitignore` (add `.superpowers/`)
- Test: `site/tests/e2e/class-help-db.spec.ts`

**Interfaces:**
- Produces (SQL):
  - `quiz_attempts.locale public.locale_code null` (new column).
  - table `public.practice_assignments(id bigint identity pk, class_id uuid → classes on delete cascade, student_id uuid → profiles on delete cascade, unit_id uuid → units on delete cascade, created_at timestamptz default now(), completed_at timestamptz, quiz_attempt_id bigint → quiz_attempts on delete set null, score numeric(5,2))`; RLS on, **no policies**; partial unique index `(class_id, student_id, unit_id) where completed_at is null`; indexes on `(student_id, unit_id)` and `(class_id)`.
  - trigger on `quiz_attempts` after update when `old.completed_at is null and new.completed_at is not null`: set `completed_at, quiz_attempt_id, score` on every pending assignment with that `student_id, unit_id` and `created_at <= new.completed_at`.
  - `public.class_recent_attempts(p_class_id uuid) returns table(student_id uuid, display_name text, unit_id uuid, unit_title jsonb, source text /* 'check' | 'quiz' */, locale text, completed_at timestamptz, score numeric /* quiz only, null for checks */, questions jsonb /* [{question, options, correctOption, bankIndex?}] */, answers jsonb)`: one row per (current member, unit of the class's subject and grade) — the latest completed check or quiz attempt in the last 30 days. Raises `not_allowed` unless caller owns the class and it is active. Strips `explanation`, `lessonPositions`, `prerequisite` from questions.
  - `public.class_practice(p_class_id uuid) returns table(student_id uuid, unit_id uuid, created_at timestamptz, completed_at timestamptz, score numeric)`: the class's assignments for current members; same access rule.
  - `public.assign_practice(p_class_id uuid, p_unit_id uuid, p_student_ids uuid[]) returns integer`: inserts pending rows for ids that are current members (others skipped), `on conflict … do nothing`; returns rows created. Raises `not_allowed` (not owner, ended class, or more than 200 ids) or `invalid_unit` (unit not of the class's subject and grade).
  - `public.my_practice() returns table(unit_id uuid, assigned_at timestamptz)`: for `auth.uid()`, pending assignments from active classes the student is still a member of, created in the last 14 days, one row per unit (earliest `assigned_at`).
  - Grants: execute to `authenticated` only; revoke from `public, anon`.

- [ ] **Step 1: Write the failing tests** in `class-help-db.spec.ts` (pattern: `parent-links-db.spec.ts`; teacher via `createTestUser(tag,"teacher")` with `profiles.school_id` set, class via `create_class`, student joins via `join_class`; seed attempts with the admin client):
  - `class_recent_attempts returns the latest attempt per student and unit` — a check at 40% 3 days ago and a quiz at 80% 1 day ago on the same unit return one row, source `quiz`, score 80; an attempt 31 days old and a unit of another subject are absent.
  - `only the class's active teacher can read results` — another teacher, the student, and the owner after `archived_at` is set all get `not_allowed`.
  - `assign_practice creates once per student and skips non-members` — first call with [member, outsider] returns 1, second returns 0; another subject's unit raises `invalid_unit`.
  - `finishing a quiz on the unit completes practice from every class` — two classes assign the same unit; completing a quiz (admin update of `completed_at`, `score` 70) sets both assignments' `score` 70 and `quiz_attempt_id`; a quiz completed before the assignment's `created_at` leaves it pending.
  - `my_practice shows each unit once and hides stale, ended or left classes` — two classes same unit → 1 row; after `created_at` set 15 days back → 0; after leaving class or archiving → 0.
  - `students cannot read or write assignments directly` — student `select` from `practice_assignments` returns no rows; student `assign_practice` raises `not_allowed`.
- [ ] **Step 2: Run, expect FAIL** — `npx playwright test tests/e2e/class-help-db.spec.ts --project=desktop --workers=1` → functions not found.
- [ ] **Step 3: Write the migration** (latest-attempt selection: union completed `check_attempts` and `quiz_attempts` for members and matching units with `completed_at > now() - interval '30 days'`, then `distinct on (student_id, unit_id) … order by completed_at desc`).
- [ ] **Step 4: Ask the owner, then `npx supabase db push`**; regenerate types (`npx supabase gen types typescript --linked > src/lib/supabase/generated.types.ts`) and copy to the teacher repo.
- [ ] **Step 5: Run, expect PASS** (same command).
- [ ] **Step 6: Commit** both repos: `feat(db): practice assignments and class results functions`.

### Task 2: Student app records bank position and locale

**Files:**
- Modify: `site/src/server/actions/revision.ts` (`startQuiz`), `site/src/server/actions/check.ts` (attempt creation, line ~68)
- Test: `site/tests/e2e/class-help-student.spec.ts`

**Interfaces:**
- Produces: every new `quiz_attempts.questions[i]` and `check_attempts.questions[i]` carries `bankIndex: number` (its index in the bank before shuffling); `quiz_attempts.locale` is set to the bank locale used.

- [ ] **Step 1: Failing test** `new quizzes and checks record each question's bank position and language` — student opens a unit quiz and a starting check through the UI; admin reads the attempts: every question has an integer `bankIndex`, all distinct, and `quiz_attempts.locale` equals `"en"`.
- [ ] **Step 2: Run, expect FAIL** (`bankIndex` undefined).
- [ ] **Step 3: Implement** — map `bank.questions` to `{ ...q, bankIndex: i }` before `shuffled(...)`; pass `locale` into the quiz insert. Marking code is unchanged (Zod strips the extra key when parsing).
- [ ] **Step 4: Run, expect PASS**; also run `revision.spec.ts starting-check.spec.ts` → still pass.
- [ ] **Step 5: Commit** `feat(revision): record bank position and locale on attempts`.

### Task 3: Assigned practice on the Today page

**Files:**
- Modify: `site/src/server/today.ts`, `site/src/components/today/today-plan.tsx`, `site/messages/{en,fr,mfe}.json`
- Test: `site/tests/e2e/class-help-student.spec.ts`

**Interfaces:**
- Consumes: `my_practice()` (Task 1).
- Produces: `TodayPlan.practice: { unitId: string; subjectId: SubjectId; unitTitle: Json }[]` (units of the student's current subjects and grade only, oldest assignment first).
- Messages: `today.practiceTitle` = "Your teacher set you practice: {unit}", `today.practiceDetail` = "{subject} · Short quiz".

- [ ] **Step 1: Failing tests:**
  - `practice set by a teacher is first on Today and opens the unit quiz` — seed a class + assignment (admin insert); `/learn` shows the practice step above all other steps; its link is `/revision/<subject>/<unit>/quiz`.
  - `finishing the practice quiz removes it from Today` — complete the quiz in the UI; back on `/learn` the step is gone.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** — `getTodayPlan` calls `supabase.rpc("my_practice")` in its `Promise.all`, joins unit rows, filters to student subjects and grade; `TodayPlan` pushes one step per practice unit before the cards step (icon `ClipboardCheck`, subject style).
- [ ] **Step 4: Run, expect PASS**; run `today.spec.ts` and axe audit spec → pass.
- [ ] **Step 5: Commit** `feat(today): teacher-assigned practice first on Today`.

### Task 4: Struggles logic (teacher app)

**Files:**
- Create: `teacher/src/lib/struggles.ts`
- Test: `teacher/tests/e2e/struggles-logic.spec.ts`

**Interfaces:**
- Consumes: rows of `class_recent_attempts` and `class_practice` (Task 1 types).
- Produces:
  - `attemptScore(row: RecentAttempt): number` — percent 0–100.
  - `practiceStatus(p: Practice | undefined, now: Date): "pending" | "done" | "expired" | null` — `expired` when pending and older than 14 days.
  - `buildStruggles(rows: RecentAttempt[], practice: Practice[], now: Date): Topic[]` where `Topic = { unitId; unitTitle: Json; students: { studentId; name: string | null; score: number; source: "check" | "quiz"; completedAt: string; practice: { status: "pending" | "done" | "expired"; score: number | null } | null }[]; mostMissed: { question: string; locale: string | null } | null }`.
  - `STRUGGLE_BELOW = 50`.

- [ ] **Step 1: Failing tests:**
  - check of 8 with 2 right, 3 wrong, 3 don't-know → `attemptScore` 25; quiz row with `score` 50 → 50.
  - `answers` shorter than `questions` or containing null → missing counted wrong, no throw.
  - score 50 is not struggling, 49.99 is.
  - topics sorted by student count desc, then average score asc; students sorted by score asc.
  - most missed: two students miss `bankIndex` 3 in `en` and one misses `bankIndex` 3 in `fr` → the `en` question; rows without `bankIndex` match by exact text within the same source; a tie goes to the more recent attempt.
  - practice older than 14 days and not done → `expired`; completed → `done` with score.
- [ ] **Step 2: Run, expect FAIL** — `npx playwright test tests/e2e/struggles-logic.spec.ts --project=desktop`.
- [ ] **Step 3: Implement** pure functions (no imports beyond types).
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(classes): struggles logic`.

### Task 5: Class page section and assign action (teacher app)

**Files:**
- Create: `teacher/src/components/classes/struggles-section.tsx`, `teacher/src/components/classes/assign-practice-button.tsx`
- Modify: `teacher/src/app/classes/[id]/page.tsx`, `teacher/src/server/actions/classes.ts`, `teacher/messages/{en,fr,mfe}.json`
- Test: `teacher/tests/e2e/classes.spec.ts`

**Interfaces:**
- Consumes: `buildStruggles` (Task 4); `class_recent_attempts`, `class_practice`, `assign_practice` (Task 1).
- Produces: server action `assignPractice(classId: string, unitId: string, studentIds: string[]): Promise<{ ok: true; created: number } | { ok: false; error: "notAllowed" | "failed" }>` (revalidates `/classes/<id>`); link target `/classes/<id>/help/<studentId>/<unitId>` (Task 6).
- Messages (`classes.help.*`): `title` "Topics where students struggle", `count` "{count, plural, one {# student} other {# students}}", `mostMissed` "Most missed: {question}", `assignAll` "Assign practice to all {count}", `assignOne` "Assign practice", `pending` "Practice set", `done` "Practice done · {score}%", `expired` "Practice not done", `onTrack` "Everyone is on track.", `noResults` "Results appear once students take starting checks and quizzes.", `assigned` "Practice set for {count, plural, one {# student} other {# students}}.", `failed` "Could not set practice. Try again.".

- [ ] **Step 1: Failing tests** (extend `classes.spec.ts`, seed attempts with the admin client):
  - `the class page lists topics where students struggle` — two students below 50% on one unit, one above: card shows unit title, "2 students", both names, the most-missed question text; the third student is absent.
  - `assign practice to all sets it once` — click "Assign practice to all 2" → status message, both students show "Practice set"; admin sees 2 rows; clicking again creates none.
  - `a class with no results shows the empty state` — and a class where all pass shows "Everyone is on track."
  - `an ended class shows no struggling section`.
  - axe passes and page width ≤ 360 at 360 px with the section visible.
- [ ] **Step 2: Run, expect FAIL** — `npx playwright test tests/e2e/classes.spec.ts --workers=1`.
- [ ] **Step 3: Implement** — page calls both RPCs only when `!cls.archived_at`, renders `StrugglesSection` above the roster grid; unit titles through the existing localized-title helper; assign button is a client component calling the action with `useTransition` and announcing the result in a `role="status"` region.
- [ ] **Step 4: Run, expect PASS**; lint, typecheck; restore CRLF.
- [ ] **Step 5: Commit** `feat(classes): topics where students struggle, with assign practice`.

### Task 6: A student's answers page (teacher app)

**Files:**
- Create: `teacher/src/app/classes/[id]/help/[studentId]/[unitId]/page.tsx`
- Modify: `teacher/messages/{en,fr,mfe}.json`
- Test: `teacher/tests/e2e/classes.spec.ts`

**Interfaces:**
- Consumes: `class_recent_attempts`, `class_practice` (filtered to the student and unit), `attemptScore`, `AssignPracticeButton`.
- Messages (`classes.answers.*`): `title` "{name} · {unit}", `source.check` "Starting check", `source.quiz` "Quiz", `summary` "{source}, {date} · {right} of {total} right", `theirAnswer` "Answer: {answer}", `noAnswer` "No answer", `rightAnswer` "Right answer: {answer}", `right` "Right", `practiceHistory` "Practice", `back` "Back to class".

- [ ] **Step 1: Failing tests:**
  - `a teacher sees which questions a student got wrong` — page lists each question; wrong ones show the student's answer and the right answer; "{right} of {total} right" correct.
  - `question text is shown as plain text` — a seeded question `"<b>bold</b> 2/3"` appears literally and no `<b>` element is rendered.
  - `another teacher's class or an unknown student gives not found`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** — server page; `notFound()` when the RPC errors or no row matches; options shown as plain text; assign button for this one student unless pending.
- [ ] **Step 4: Run, expect PASS**; lint, typecheck, build; restore CRLF.
- [ ] **Step 5: Commit** `feat(classes): a student's answers and practice for a unit`.

### Task 7: Full suites and go-live

- [ ] **Step 1:** Full suites: site `npm test` (redirect to a log; rerun failures alone), teacher `npm test --workers=1`; lint, typecheck, build in both.
- [ ] **Step 2:** Final whole-branch review; fix Critical/Important with a failing test first.
- [ ] **Step 3 (ask owner first):** merge `feat/class-help` into `main` and push both repos (migration already applied in Task 1).
- [ ] **Step 4:** Live walkthrough with throwaway accounts (teacher class, struggling student, assign, student Today item, quiz done, card updates), then delete them.
- [ ] **Step 5:** Update the executive doc "myKPT: what it does and how it works" (teachers see who is struggling and can set practice) and memory.
