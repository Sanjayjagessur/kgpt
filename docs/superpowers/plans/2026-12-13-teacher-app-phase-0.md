# Teacher App Phase 0 (Foundations) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Teachers apply for an account, Ministry staff approve them, approved teachers create classes with join codes, students join from myKPT, and the Ministry sees a first overview dashboard. No AI calls.

**Architecture:** A new Next.js app `mykpt/teacher/` in its own git repo, on the same Supabase project as the student app (`mykpt/site/`). All database changes are migrations in `site/supabase/migrations`. Every privileged write is a `security definer` Postgres function that checks the caller's role. The teacher app needs **no service-role key at runtime**. The student app gets one new page: "My classes".

**Tech Stack:** Next.js 16.3.6 (App Router, `proxy.ts`), TypeScript strict, Tailwind v4 + shadcn (Base UI), next-intl (en/fr/mfe, no locale routing), Supabase (Postgres, Auth, RLS), zod 4, Playwright + axe.

**Spec:** `site/docs/superpowers/specs/2026-12-13-teacher-app-plan.md` (Phase 0, §2 Architecture, §8 decisions).

## Global Constraints

- Every new table has RLS enabled. Policies use `(select auth.uid())`. Index every FK and policy column.
- Roles are never writable from the browser. `profiles.role` stays outside the `grant update (...)` column list.
- Teachers never read `chats` or `chat_messages`. Phase 0 adds **no** teacher policies on any student table.
- All UI text goes through next-intl, with keys in `messages/en.json`, `fr.json` and `mfe.json` in each app. Kreol wording is marked for native review.
- Mobile first: test at 360px. Touch targets ≥ 40px. Copy is sentence case, buttons say what happens, errors say how to fix.
- Teacher sign-up fields: full name (2–80 chars), school (from `schools`), subjects (1+ from `SUBJECT_IDS`), staff number (optional, ≤ 40), note to the reviewer (optional, ≤ 500).
- School list: placeholder test schools only, `is_placeholder = true`. Never real school names.
- Phase 0 sends no email. Decision status is shown in the app.
- First `ministry_admin` accounts are set by hand with a script. No sign-up path to that role.
- After each task: `npm run lint`, `npm run typecheck`, `npm run build`, then the task's Playwright tests, in the app that changed.
- Windows: commit with `git commit -F <msgfile>` (inline `-m` quoting breaks in PowerShell). End messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Stop and ask the owner** before `npx supabase db push` (the database is shared with the live student app), before any `git push` of `site/` (main deploys production), and before creating the GitHub repo, Vercel project or Supabase Auth settings.
- Student-app work happens on branch `feat/teacher-phase0` in `site/`.

## Review Focus

1. **A teacher who already has a myKPT student account applies with it.** Approval turns the role to `teacher`, and their old student rows stay untouched. `join_class` must refuse non-students (`not_student`). Test in Task 2.
2. **Join codes typed loosely** (lowercase, spaces, `ABCD-EFGH`, `abcd efgh`) must work. Test in Task 2 (SQL) and Task 4 (UI).
3. **Two Ministry staff decide the same application at once.** The second decision must fail with `invalid_state`, never overwrite the first. Test in Task 1.
4. **Resubmitting after "needs information"** returns the request to `pending`, clears the old reason, and keeps the form prefilled with the previous answers. Test in Task 1 (SQL) and Task 7 (UI).
5. **A signed-in student or teacher opens `/admin/...` by URL.** They are redirected, and the DB functions refuse anyway (`not_allowed`). Test in Task 6 (routing logic) and Task 1/3 (SQL).

---

## Shared names (used across tasks)

**Enums:**
- `public.user_role` gains `'ministry_admin'`
- new `public.application_status`: `'pending' | 'needs_info' | 'approved' | 'rejected'`

**SQL errors:** functions `raise exception` with exactly one of these messages:
`not_allowed`, `not_student`, `invalid_input`, `invalid_state`, `reason_required`, `subject_not_allowed`, `class_archived`.

**Join code:** 8 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, stored without a dash, shown as `ABCD-EFGH`. Normalise input as uppercase with every non-alphanumeric character removed.

---

### Task 1: Roles, schools, audit log, teacher applications (database)

**Files:**
- Create: `site/supabase/migrations/20261214000000_ministry_admin_role.sql` (only `alter type public.user_role add value 'ministry_admin';`. A separate file, because a new enum value can't be used in the same transaction.)
- Create: `site/supabase/migrations/20261214000100_teacher_applications.sql`
- Create: `site/tests/e2e/teacher-db.spec.ts`
- Modify: `site/tests/e2e/helpers/supabase.ts` (add helpers)

**Interfaces:**
- Produces (tables):
  - `public.schools(id uuid pk default gen_random_uuid(), name text not null, zone text not null, school_type text not null, is_placeholder boolean not null default false, created_at timestamptz)`. Readable by `authenticated`. Seed 6 rows: `Test School A`…`Test School F`, zones `Zone 1`–`Zone 4`, types `State secondary` / `Private secondary`, all `is_placeholder = true`.
  - `public.audit_log(id bigint identity pk, actor_id uuid, action text not null, target_type text not null, target_id uuid, details jsonb not null default '{}', created_at timestamptz)`. RLS on. Select only for `ministry_admin`. No insert policy: written inside definer functions only.
  - `public.teacher_applications(id uuid pk, user_id uuid unique not null references auth.users on delete cascade, full_name text, school_id uuid references schools, subjects text[] not null, staff_number text, note text, status application_status not null default 'pending', decision_reason text, decided_by uuid, decided_at timestamptz, created_at, updated_at)`. Checks: name 2–80 chars, `cardinality(subjects) >= 1`, staff ≤ 40, note ≤ 500. Select policy: own row, or caller is `ministry_admin`. **No** insert/update/delete policies.
- Produces (functions, all `security definer`, `set search_path = ''`, execute granted to `authenticated` only):
  - `private.has_role(r public.user_role) returns boolean`: stable; true if the caller's profile has role `r`.
  - `public.submit_teacher_application(p_full_name text, p_school_id uuid, p_subjects text[], p_staff_number text, p_note text) returns uuid`
    - Caller must have role `student`, else `not_allowed`.
    - Every subject must exist in `public.subjects`, and the school must exist, else `invalid_input`.
    - Inserts a row; or, if the caller's row is in `needs_info` or `rejected`, updates it, sets `pending` and clears the decision fields. A row already `pending` or `approved` raises `invalid_state`.
    - Writes audit `application.submitted`.
  - `public.decide_teacher_application(p_application_id uuid, p_decision public.application_status, p_reason text) returns void`
    - Caller must be `ministry_admin`, else `not_allowed`.
    - `p_decision` must be one of `approved`/`needs_info`/`rejected`, else `invalid_input`.
    - Reason (trimmed, non-empty) is required for `needs_info`/`rejected`, else `reason_required`.
    - The row must be `pending`, else `invalid_state`. Use `update … where status = 'pending'` and check the affected row count, so the second of two simultaneous decisions fails.
    - On `approved`: set `profiles.role = 'teacher'` and `profiles.school_id`.
    - Writes audit `application.decided` with `{decision, reason}`.
- Produces (test helpers in `helpers/supabase.ts`):
  - `createTestUser(tag: string, role?: "student" | "teacher" | "ministry_admin"): Promise<{id, email, password}>` sets the role with the admin client.
  - `signedInClient(email: string, password: string): Promise<SupabaseClient>`

- [ ] **Step 1: Write failing tests in `teacher-db.spec.ts`** (skip pattern copied from `rls.spec.ts`: one project, needs keys). Test names:
  - `student submits an application and sees only their own`: submit returns an id; select shows 1 row with `status = 'pending'`; another student's select returns 0 rows.
  - `second submit while pending is refused`: error message contains `invalid_state`.
  - `invalid input is refused`: an unknown subject, `[]`, or an unknown school id each give `invalid_input`.
  - `students cannot write applications, audit log or schools directly`: insert/update on each returns an error.
  - `only ministry admins can decide`: student and teacher get `not_allowed`.
  - `approval makes the account a teacher at that school`: profile `role = 'teacher'`, `school_id` matches, and the audit log has an `application.decided` row with `decision = 'approved'`.
  - `reject and needs_info require a reason`: an empty or whitespace reason gives `reason_required`.
  - `resubmit after needs_info returns to pending and clears the reason`: Review Focus 4.
  - `simultaneous decisions: the second fails`: run two admin clients with `Promise.allSettled`; exactly one fulfils, and the other's error contains `invalid_state`. Review Focus 3.
  - `teacher cannot submit an application`: `not_allowed`.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/teacher-db.spec.ts --project=desktop`. Expected: FAIL (functions missing). The tests run against the linked database only after Task 3's push, so until then confirm they fail for the right reason by reading the error text.
- [ ] **Step 3: Write both migration files** as specified in Interfaces. Index `teacher_applications(status)`, `(school_id)`, `audit_log(target_id)` and `(actor_id)`.
- [ ] **Step 4: Static check.** Run `npx supabase db lint` if the local stack is available; otherwise re-read each function against the Interfaces block. Tests turn green in Task 3.
- [ ] **Step 5: Commit** on `feat/teacher-phase0`: `feat(db): teacher applications, schools, audit log, ministry_admin role`.

### Task 2: Classes and membership (database)

**Files:**
- Create: `site/supabase/migrations/20261214000200_classes.sql`
- Modify: `site/tests/e2e/teacher-db.spec.ts`

**Interfaces:**
- Consumes: `private.has_role`, `audit_log`, approved `teacher_applications` (for subjects and teacher name).
- Produces (tables):
  - `public.classes(id uuid pk, teacher_id uuid not null references profiles on delete cascade, school_id uuid not null references schools, subject_id text not null references subjects, grade smallint check 7–13, name text 1–60 chars, join_code text unique not null, academic_year smallint not null, archived_at timestamptz, created_at)`. Select policy: `teacher_id = (select auth.uid())`. No write policies.
  - `public.class_members(class_id uuid references classes on delete cascade, student_id uuid references profiles on delete cascade, joined_at timestamptz default now(), primary key (class_id, student_id))`. Select policy: own rows (`student_id`) or the class's teacher. No write policies. Index `student_id`.
- Produces (definer functions, granted to `authenticated`):
  - `public.create_class(p_name text, p_subject_id text, p_grade smallint, p_academic_year smallint) returns table(id uuid, join_code text)`
    - Caller must be `teacher`, else `not_allowed`.
    - The subject must be in the teacher's approved application subjects, else `subject_not_allowed`.
    - `school_id` comes from the profile. Generates a unique code, retrying on collision. Writes audit `class.created`.
  - `public.archive_class(p_class_id uuid) returns void`: own class only, else `not_allowed`. Writes audit `class.archived`.
  - `public.join_class(p_code text) returns table(class_id uuid, class_name text, subject_id text, grade smallint, teacher_name text)`
    - Caller must be `student`, else `not_student`.
    - Normalises the code. An unknown code returns **zero rows** (no exception).
    - An archived class gives `class_archived`. Joining twice is a no-op that returns the same row.
  - `public.leave_class(p_class_id uuid) returns void`: the caller's own membership.
  - `public.remove_class_member(p_class_id uuid, p_student_id uuid) returns void`: class teacher only, else `not_allowed`. Writes audit `class.member_removed`.
  - `public.class_roster(p_class_id uuid) returns table(student_id uuid, display_name text, grade smallint, joined_at timestamptz)`: class teacher only, else `not_allowed`.
  - `public.my_classes() returns table(class_id uuid, class_name text, subject_id text, grade smallint, teacher_name text, joined_at timestamptz, archived boolean)`: the caller's memberships. `teacher_name` is the teacher's `teacher_applications.full_name`.

- [ ] **Step 1: Add failing tests:**
  - `teacher creates a class and gets an 8-character code`: matches `/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/`.
  - `teacher cannot create a class for a subject they did not apply for`: `subject_not_allowed`.
  - `student and ministry admin cannot create classes`: `not_allowed`.
  - `student joins with a loosely typed code`: for each of `code.toLowerCase()`, `code.slice(0,4)+"-"+code.slice(4)` and `" " + code.toLowerCase().split("").join(" ")`, one row is returned. Review Focus 2.
  - `joining twice keeps one membership`
  - `unknown code returns nothing`: zero rows, no error.
  - `archived class cannot be joined; my_classes shows it as archived`
  - `teacher accounts cannot join classes`: `not_student`. Review Focus 1.
  - `teacher sees own roster, not another teacher's`: own roster has the student's `display_name`; the other teacher's roster gives `not_allowed`.
  - `teacher cannot read a student's chats or profile directly`: as the teacher, select `chats` and `profiles` filtered by the student id; both return `[]`.
  - `student leaves; teacher removes`: membership is gone in each case.
- [ ] **Step 2: Confirm the tests fail** for the missing functions.
- [ ] **Step 3: Write the migration** per Interfaces.
- [ ] **Step 4: Static check** as in Task 1.
- [ ] **Step 5: Commit** `feat(db): classes, join codes and membership`.

### Task 3: Ministry overview function, then apply the migrations (gate)

**Files:**
- Create: `site/supabase/migrations/20261214000300_ministry_overview.sql`
- Modify: `site/tests/e2e/teacher-db.spec.ts`, `site/src/lib/supabase/generated.types.ts` (regenerated), `site/src/lib/supabase/database.types.ts` (add `ApplicationStatus`, `SchoolRow`, `ClassRow`, `TeacherApplicationRow` aliases)

**Interfaces:**
- Produces: `public.ministry_overview() returns jsonb`. Caller must be `ministry_admin`, else `not_allowed`. Shape:
  ```json
  { "schools": {"real": 0, "placeholder": 6},
    "teachers": 0, "students": 0, "classes": 0, "pendingApplications": 0,
    "activeStudentsByWeek": [{"weekStart": "2026-12-07", "count": 0}],
    "teachersSignedInLast7Days": 0 }
  ```
  - `students`: profiles with `role = 'student'` and `onboarded_at` not null.
  - `classes`: non-archived only.
  - `activeStudentsByWeek`: the last 8 ISO weeks, oldest first, distinct `user_id` in `study_days`. Weeks with no activity are included as 0.
  - `teachersSignedInLast7Days`: from `auth.users.last_sign_in_at`.
- [ ] **Step 1: Add failing tests:** `ministry overview: admin only` (student and teacher get `not_allowed`), and `ministry overview counts` (8 week entries, numbers ≥ 0, `pendingApplications` goes up by 1 after a new submit).
- [ ] **Step 2: Write the migration.**
- [ ] **Step 3: STOP and ask the owner:** "Apply 4 database migrations (ministry_admin role, teacher applications, classes, ministry overview) to the shared Supabase project?" Only after a yes, run `npx supabase db push`.
- [ ] **Step 4: Regenerate types:** `npx supabase gen types typescript --linked > src/lib/supabase/generated.types.ts`, then add the aliases to `database.types.ts`.
- [ ] **Step 5: Run** `npx playwright test tests/e2e/teacher-db.spec.ts tests/e2e/rls.spec.ts --project=desktop`. Expected: all PASS (the existing `rls.spec.ts` still passes).
- [ ] **Step 6: Run** `npm run lint && npm run typecheck && npm run build`. Expected: clean.
- [ ] **Step 7: Commit** `feat(db): ministry overview; regenerate types`.

### Task 4: "My classes" in the student app

**Files:**
- Create: `site/src/app/(app)/(shell)/classes/page.tsx`
- Create: `site/src/components/classes/join-class-form.tsx` (client), `site/src/components/classes/class-list.tsx`
- Create: `site/src/server/actions/classes.ts`
- Create: `site/src/lib/join-code.ts`
- Modify: `site/src/components/shell/profile-menu.tsx` (add a "My classes" item after Notes), `site/messages/{en,fr,mfe}.json` (new `classes` namespace)
- Test: `site/tests/e2e/classes.spec.ts`, `site/tests/e2e/join-code-logic.spec.ts`

**Interfaces:**
- Consumes: `join_class`, `leave_class`, `my_classes` (Task 2).
- Produces:
  - `normalizeJoinCode(input: string): string` (uppercase, alphanumerics only)
  - `isValidJoinCode(code: string): boolean` (8 chars from the alphabet)
  - `formatJoinCode(code: string): string` returns `"ABCD-EFGH"`
  - `joinClass(prev: JoinState, formData: FormData): Promise<JoinState>` where `JoinState = {status:"idle"} | {status:"joined"; className: string} | {status:"error"; error: "format" | "notFound" | "archived" | "generic"}`
  - `leaveClass(classId: string): Promise<void>` (`"use server"`, revalidates `/classes`)
- [ ] **Step 1: Write failing logic tests** in `join-code-logic.spec.ts`. `normalizeJoinCode(" abcd-efgh ")` is `"ABCDEFGH"`. `isValidJoinCode("ABCDEFGH")` is true; `"ABCDEFG"`, `"ABCDEFG0"` and `"ABCDEFGI"` are false. `formatJoinCode("ABCDEFGH")` is `"ABCD-EFGH"`.
- [ ] **Step 2: Run them, expect FAIL; implement `join-code.ts`; run, expect PASS.**
- [ ] **Step 3: Write failing UI tests** in `classes.spec.ts`. Seed a teacher and class through the helpers (approve via admin client, then `create_class` as the teacher). Test names:
  - `student joins a class with a code typed in lowercase and sees it listed` (class name, subject, teacher name visible)
  - `wrong code shows how to fix it` (the error text from `classes.errors.notFound` is visible)
  - `student leaves a class`
  - `classes page passes axe` (reuse the axe pattern from `audit.spec.ts`)
- [ ] **Step 4: Implement the page, form, list, action and i18n keys.** Validate the format client- and server-side before calling the RPC. Map zero rows to `notFound` and `class_archived` to `archived`. Mark the new `mfe` strings for Kreol review in the commit message.
- [ ] **Step 5: Run** `npx playwright test tests/e2e/classes.spec.ts tests/e2e/join-code-logic.spec.ts`, plus lint, typecheck and build. Expected: PASS on `mobile-360` and `desktop`.
- [ ] **Step 6: Screenshots** at 360px and 1280px into `site/docs/screenshots/teacher-phase0/`, then commit `feat: students join classes with a code`. Do **not** merge to main or push. The owner decides when it goes live (Task 11).

### Task 5: Teacher app scaffold (new repo)

**Files:**
- Create: `mykpt/teacher/` via `npx create-next-app@16.3.6 teacher --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm`, then pin the same versions as `site/package.json` for: next, react, react-dom, next-intl, @supabase/ssr, @supabase/supabase-js, @base-ui/react, zod, lucide-react, motion, sonner, class-variance-authority, tw-animate-css, server-only, @playwright/test, @axe-core/playwright.
- Copy from `site/` (same relative paths): `src/app/globals.css`, `components.json`, `src/lib/utils.ts`, `src/lib/supabase/{client,server,env,proxy,database.types,generated.types}.ts`, `src/components/ui/{button,button-link,card,input,label,textarea,select,checkbox,badge,dialog,separator,sonner,skeleton}.tsx`, `src/i18n/request.ts`, `src/config/subjects.ts`, fonts and providers setup from `src/app/layout.tsx`, `playwright.config.ts`, `tests/e2e/helpers/supabase.ts`, `.prettierrc*`, `eslint.config.mjs`.
- Create: `teacher/README.md` with a "Copied from site" table (file, source path, `site` commit hash) and the rule "after every migration in site, copy `generated.types.ts` and `database.types.ts` here".
- Create: `teacher/.env.example` with `NEXT_PUBLIC_SUPABASE_URL=` and `NEXT_PUBLIC_SUPABASE_ANON_KEY=` (no service key at runtime), plus `NEXT_PUBLIC_SITE_URL=` and a comment that `SUPABASE_SERVICE_ROLE_KEY=` is only for `scripts/`.
- Create: `teacher/CLAUDE.md`, a short version of the site rules: Global Constraints, plus "this app never uses the service role at runtime".
- Create: `teacher/messages/{en,fr,mfe}.json` with `common`, `meta`.

**Interfaces:**
- Produces: a building app; `createClient()` (server) and `createBrowserClient` usage as in site; `Database` types.

- [ ] **Step 1: Scaffold, copy, pin versions, `npm install`.**
- [ ] **Step 2: Adjust copied `src/lib/supabase/proxy.ts`.** Public paths are `["/sign-in", "/sign-up", "/auth"]`. Signed-out users go to `/sign-in`. Signed-in users on `/sign-in` or `/sign-up` go to `/`.
- [ ] **Step 3: Write a smoke test** `tests/e2e/smoke.spec.ts`: `signed-out visitor is sent to sign-in` (visiting `/` ends on `/sign-in`, and the page passes axe).
- [ ] **Step 4: Run** `npm run lint && npm run typecheck && npm run build && npx playwright test`. Expected: PASS.
- [ ] **Step 5:** `git init`, add `.gitignore` (copy site's), commit `chore: scaffold teacher app`. No remote yet.

### Task 6: Accounts, sign-in and access routing (teacher app)

**Files:**
- Create: `teacher/src/lib/access.ts`, `teacher/src/server/session.ts`
- Create: `teacher/src/app/(auth)/{layout.tsx,actions.ts,sign-in/page.tsx,sign-up/page.tsx}` and `teacher/src/app/auth/callback/route.ts` (adapted from site)
- Create: `teacher/src/app/page.tsx` (redirects to `routeFor(account)`)
- Test: `teacher/tests/e2e/access-logic.spec.ts`, `teacher/tests/e2e/auth.spec.ts`

**Interfaces:**
- Produces:
  - `type AccountState = { kind: "signedOut" } | { kind: "ministryAdmin"; id: string } | { kind: "teacher"; id: string } | { kind: "applicant"; id: string; application: null | { status: "pending" | "needs_info" | "rejected"; reason: string | null } }`
  - `routeFor(a: AccountState): string`:
    - signedOut → `/sign-in`
    - ministryAdmin → `/admin`
    - teacher → `/classes`
    - applicant with no application or `needs_info` → `/apply`
    - applicant `pending` or `rejected` → `/status`
  - `canOpen(pathname: string, a: AccountState): boolean`:
    - `/admin*` only for ministryAdmin
    - `/classes*` only for teacher
    - `/apply` only for an applicant with no application or `needs_info`
    - `/status` only for an applicant
  - `getAccount(): Promise<AccountState>` (cached per request; reads own profile and own application with the session client)
  - `requireAccess(pathname: string): Promise<AccountState>` redirects to `routeFor` when `canOpen` is false. Called in each area's `layout.tsx`.
- [ ] **Step 1: Write failing logic tests:** a table test covering every `AccountState` kind × the paths `/admin`, `/admin/applications/x`, `/classes`, `/classes/x`, `/apply`, `/status`, with the expected booleans and `routeFor` results above. This covers Review Focus 5.
- [ ] **Step 2: Run, expect FAIL; implement `access.ts`; run, expect PASS.**
- [ ] **Step 3: Write failing UI tests** in `auth.spec.ts`:
  - `new applicant signs in and lands on the application form`
  - `ministry admin lands on the overview`
  - `teacher opening /admin is sent to classes`
  - `student opening /admin/applications is sent to the form`

  Use pre-created users from the helpers. Sign-up is covered by the existing Supabase flow; test only that the page renders and passes axe.
- [ ] **Step 4: Implement session, auth pages (adapted from site, own i18n `auth` keys), callback and root redirect.** Also create placeholder pages (heading only, behind `requireAccess`) for `/admin`, `/classes`, `/apply` and `/status`, so the redirects have somewhere to land. Tasks 7–10 replace them.
- [ ] **Step 5: Run** the tests, lint, typecheck and build. Expected: PASS. **Commit** `feat: accounts and access routing`.

### Task 7: Application form and status page

**Files:**
- Create: `teacher/src/lib/application.ts`, `teacher/src/server/actions/application.ts`
- Create: `teacher/src/app/(applicant)/{layout.tsx,apply/page.tsx,status/page.tsx}`, `teacher/src/components/application/application-form.tsx`
- Modify: `teacher/messages/*.json` (`apply`, `status` namespaces)
- Test: `teacher/tests/e2e/application-logic.spec.ts`, `teacher/tests/e2e/application.spec.ts`

**Interfaces:**
- Consumes: `submit_teacher_application` (Task 1), `routeFor` (Task 6).
- Produces:
  - `applicationSchema` (zod): `fullName` trimmed 2–80, `schoolId` uuid, `subjects` non-empty array of `SubjectId`, `staffNumber` trimmed ≤ 40 → `null` when empty, `note` trimmed ≤ 500 → `null` when empty.
  - `submitApplication(prev: ApplyState, formData: FormData): Promise<ApplyState>`. On success it redirects to `/status`. Errors map per field, or to `generic`.
- [ ] **Step 1: Write failing schema tests:** valid input passes; 1-char name, 81-char name, no subjects, unknown subject, 41-char staff number and 501-char note each fail on the right field; an empty staff number becomes `null`.
- [ ] **Step 2: Run, expect FAIL; implement; run, expect PASS.**
- [ ] **Step 3: Write failing UI tests:**
  - `applicant submits and sees pending`
  - `needs_info shows the reviewer's reason and a prefilled form; resubmitting returns to pending` (set needs_info via an admin RPC as ministry admin). Review Focus 4.
  - `rejected shows the reason and no form`
  - `form passes axe at 360px`
- [ ] **Step 4: Implement.** School select lists placeholders with their zone. Subjects are checkboxes from `SUBJECTS`.
- [ ] **Step 5: Run, lint, typecheck, build. Commit** `feat: teacher application and status`.

### Task 8: Ministry approval queue

**Files:**
- Create: `teacher/src/app/admin/{layout.tsx,applications/page.tsx,applications/[id]/page.tsx}`, `teacher/src/server/actions/decide.ts`, `teacher/src/components/admin/decision-form.tsx`
- Modify: `teacher/messages/*.json` (`admin.applications`)
- Test: `teacher/tests/e2e/admin-applications.spec.ts`

**Interfaces:**
- Consumes: `decide_teacher_application`, the `teacher_applications` select policy (Task 1), `requireAccess`.
- Produces: `decideApplication(prev: DecideState, formData: FormData): Promise<DecideState>` with fields `applicationId`, `decision`, `reason`. Errors are `reasonRequired`, `alreadyDecided` (from `invalid_state`) and `generic`.
- List page: tabs Pending / Needs info / Decided, newest first. Columns: name, school (with "Test" badge when placeholder), subjects, submitted date.
- [ ] **Step 1: Write failing UI tests:**
  - `admin approves a request and it leaves the pending list`
  - `reject without a reason shows how to fix it`
  - `deciding an already decided request shows "already decided"` (decide via RPC first, then submit the stale form). Review Focus 3.
  - `queue passes axe`
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run, lint, typecheck, build. Commit** `feat: ministry approval queue`.

### Task 9: Teacher classes

**Files:**
- Create: `teacher/src/app/(teacher)/{layout.tsx,classes/page.tsx,classes/[id]/page.tsx}`, `teacher/src/server/actions/classes.ts`, `teacher/src/components/classes/{create-class-form,roster,join-code-card}.tsx`, `teacher/src/lib/join-code.ts` (copy of site's, listed in the README)
- Modify: `teacher/messages/*.json` (`classes`)
- Test: `teacher/tests/e2e/classes.spec.ts`

**Interfaces:**
- Consumes: `create_class`, `archive_class`, `class_roster`, `remove_class_member`, the `classes` select policy (Task 2).
- Produces:
  - `createClass(prev, formData): Promise<CreateClassState>`. Fields: name, subject (limited to the teacher's application subjects), grade 7–13, academic year (default: current calendar year). Redirects to `/classes/[id]`.
  - `archiveClass(classId: string): Promise<void>`
  - `removeMember(classId: string, studentId: string): Promise<void>`
- The class page shows the code large as `ABCD-EFGH` with a copy button, and the roster with name, grade and joined date.
- [ ] **Step 1: Write failing UI tests:**
  - `teacher creates a class and sees its join code`
  - `a student who joined appears in the roster` (join via RPC as a test student)
  - `teacher removes a student`
  - `archived class shows as archived and hides the code`
  - `classes page passes axe at 360px`
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Run, lint, typecheck, build. Commit** `feat: teacher classes and join codes`.

### Task 10: Ministry overview dashboard and admin script

**Files:**
- Create: `teacher/src/app/admin/page.tsx`, `teacher/src/components/admin/stat-tile.tsx`, `teacher/src/components/admin/weekly-active-chart.tsx`
- Create: `teacher/scripts/set-ministry-admin.mts`
- Modify: `teacher/messages/*.json` (`admin.overview`), `teacher/README.md` (how to run the script)
- Test: `teacher/tests/e2e/admin-overview.spec.ts`

**Interfaces:**
- Consumes: `ministry_overview()` (Task 3).
- Produces:
  - Stat tiles: real schools (placeholder count as a note), approved teachers, students, classes, pending approvals (links to the queue), teachers signed in during the last 7 days. Plus an 8-week bar chart of active students.
  - Follow the `dataviz` skill when building the chart and tiles.
  - Script usage: `node --env-file=.env.local scripts/set-ministry-admin.mts <email> [--revoke]`. It uses the service role from `.env.local` and finds the user by email. It sets `role = 'ministry_admin'`, or `--revoke` sets `'student'`. It prints the result and never prints keys. If the email is not found, it exits with code 1 and a clear message.
- [ ] **Step 1: Write failing UI tests:** `overview shows the numbers from ministry_overview` (the tile values equal the RPC result fetched in the test), `pending tile links to the queue`, `overview passes axe`.
- [ ] **Step 2: Implement the page and script.**
- [ ] **Step 3: Script check:** run it against a throwaway test user created by the helpers, check the role in the DB, run `--revoke`, check again, then delete the user.
- [ ] **Step 4: Run, lint, typecheck, build. Commit** `feat: ministry overview and admin script`.

### Task 11: Go-live steps (owner approval at each step)

No new code. Each step needs the owner's yes first.

- [ ] **Step 1:** Ask: "Create a private GitHub repo for the teacher app and push it?" Then create the repo and push.
- [ ] **Step 2:** Ask: "Create a Vercel project for the teacher app with only the public Supabase URL and anon key?" Then create it. Function region `bom1` (closest to the Mumbai database). No service-role key in Vercel.
- [ ] **Step 3:** Ask the owner to add the teacher app's URL (and `/auth/callback`) to Supabase Auth → URL configuration → Redirect URLs. Sign-up confirmation links need it.
- [ ] **Step 4:** Ask: "Merge `feat/teacher-phase0` into main and push (deploys the 'My classes' page to the live student app)?"
- [ ] **Step 5:** The owner runs `set-ministry-admin.mts` for the first real Ministry accounts.
- [ ] **Step 6:** On the live URLs, walk through one full cycle: apply, approve, create class, student joins, roster, overview. Take screenshots into `site/docs/screenshots/teacher-phase0/`. Delete the test accounts afterwards.

---

## Not in Phase 0 (by decision)

- Email notices (no provider yet).
- Teacher views of student progress (Phase 1).
- School admins and roster import.
- Real school list (waiting on the Ministry).
