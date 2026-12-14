# Parent Reports (and demo readiness) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every student has a private parent link to a read-only progress page that a parent unlocks once with their name. Students share it on WhatsApp, teachers send weekly reports on WhatsApp, and the Ministry sees how many parents are connected. Also: the student site stays awake and answers faster for the demo.

**Architecture:** One SQL function builds the report (`private.parent_report`). Thin `security definer` functions expose it to the parent page (by token plus consent id) and to the teacher (by class membership), so both always show the same numbers and the teacher app needs no service role. The student site renders `/family/[token]`; the teacher app adds a Parent column and a WhatsApp button; `ministry_insights` gains `parentsConnected`.

**Tech Stack:** Next.js 16 (App Router), Supabase Postgres (pgcrypto in `extensions`), next-intl (en/fr/mfe), Playwright and axe.

**Spec:** `site/docs/superpowers/specs/2026-12-14-parent-reports-design.md`

## Global Constraints

- Migrations only in `site/supabase/migrations`; **ask the owner before every `npx supabase db push`**, and before every `git push` (pushing `main` deploys production).
- The teacher app never holds a service-role key; it calls only `security definer` functions with the teacher's session.
- The report contains only: first name, grade, study time in the last 7 days, streak, units mastered out of total, starting checks completed in the last 30 days, up to 3 topics to work on, and the date made. Never chats, notes, flashcard text, answers, class, school or teacher name.
- No parent phone numbers are stored. The parent's name is stored only in `parent_consents`.
- "Connected" = at least one `parent_consents` row on the student's current (not replaced) link.
- Times and dates in Mauritius time (`Indian/Mauritius`).
- Ministry counts of 1 to 4 are returned as null ("Not shown"). Never seed the live database with test parents to fill it.
- All UI text goes through next-intl, in en, fr and mfe (Kreol needs native review). Mobile first at 360 px, no axe WCAG 2.1 A/AA violations, touch targets of at least 40 px.
- Parent page responses: `robots: noindex, nofollow`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`.
- Tests run against the live shared database with test accounts that delete themselves. DB tests run with `--workers=1` (Supabase limits sign-ins per IP).
- Lint with `npx eslint src tests` in site (`npm run lint` in teacher).

## Review Focus

1. A link is replaced while a parent's browser still holds a consent cookie for the old link: the old URL must show "This link doesn't work any more", never the report.
2. A consent id from another student's link, or a made-up one, is sent with a valid token: no report.
3. A brand-new student with no study, no mastery and no checks: the parent page and the teacher report show zeros and "nothing yet" lines, with no error and no empty sections that look broken.
4. A student who left the class, or was removed from it, or a class that is not the caller's: `class_student_report` and `class_parent_status` refuse.
5. A link preview (WhatsApp fetches the page without confirming): the student must not count as connected anywhere.

---

### Task 1: Demo readiness — keep the database awake and run functions near it

**Files:**
- Create: `site/vercel.json`

**Interfaces:** none.

- [ ] **Step 1:** Load the `vercel:vercel-schedules` skill and write `site/vercel.json` with `"regions": ["bom1"]` and one schedule that calls `GET /api/health` once a day at 06:00 Mauritius time (02:00 UTC), in the shape that skill gives. (Config only, so no failing test first: Supabase pauses a free project after a week with no activity, and the daily call keeps it awake.)
- [ ] **Step 2:** Run `npm run build`. Expected: success.
- [ ] **Step 3:** Commit: `chore(vercel): run functions in bom1 near the database; daily health call keeps Supabase awake`.
- [ ] **Step 4 (after the owner's OK to push, Task 8):** check that `npx vercel inspect <deployment>` shows region `bom1`, and that the schedule appears in the project.

### Task 2: Database — parent links, consent, report and Ministry count

**Files:**
- Create: `site/supabase/migrations/20261217000000_parent_links.sql`
- Modify: `site/src/lib/supabase/generated.types.ts` (regenerate), and copy it to `teacher/src/lib/supabase/generated.types.ts`
- Test: `site/tests/e2e/parent-links-db.spec.ts` (desktop only, serial, `--workers=1`)

**Interfaces:**
- Produces (all `security definer`, `set search_path = ''`, `revoke all … from public`):
  - Table `public.parent_links(id uuid pk, student_id uuid fk profiles on delete cascade, token text unique, token_hash text unique, created_at timestamptz, replaced_at timestamptz null)`, RLS on, no policies; index `(student_id) where replaced_at is null`.
  - `alter table public.parent_consents add column parent_link_id uuid references public.parent_links(id) on delete set null` plus an index.
  - `public.my_parent_link() returns jsonb {token, createdAt, consents:[{parentName, consentedAt}]}`. Students only (else `not_allowed`); creates the link on first call. Granted to `authenticated`.
  - `public.replace_parent_link() returns jsonb` (same shape, new token). Students only. Granted to `authenticated`.
  - `public.parent_link_state(p_token text) returns jsonb {valid boolean, firstName text|null}`. Granted to `anon, authenticated`.
  - `public.confirm_parent(p_token text, p_parent_name text) returns uuid` (the consent id). Raises `invalid_link`, or `invalid_name` unless the trimmed name is 1–80 characters. `terms_version = 'parent-link-2026-12'`. Granted to `anon, authenticated`.
  - `public.parent_report_by_token(p_token text, p_consent_id uuid) returns jsonb|null`. Null unless the token is current and the consent belongs to that link. Granted to `anon, authenticated`.
  - `public.class_student_report(p_class_id uuid, p_student_id uuid) returns jsonb` = the report plus `{link: token, connected: boolean}`. Raises `not_allowed` unless the caller is the class's teacher and the student is a member. Creates the link if missing. Granted to `authenticated`.
  - `public.class_parent_status(p_class_id uuid) returns table(student_id uuid, connected boolean)`. Same check. Granted to `authenticated`.
  - `private.parent_report(p_student_id uuid) returns jsonb`, with this shape (the TS type `ParentReport` in both apps mirrors it):
    `{firstName: string|null, grade: number|null, madeOn: "YYYY-MM-DD", weekSeconds: number, streakDays: number, unitsMastered: number, unitsTotal: number, checks: [{unitTitle: {en?,fr?}, subjectId, known: number, total: number, completedOn}], workOn: [{unitTitle, subjectId, score: number}]}`.
    - Streak: consecutive days with `study_days.seconds > 0` ending today or yesterday.
    - `unitsTotal`: units for the student's grade in their `student_subjects`.
    - `checks`: completed `check_attempts` from the last 30 days, newest first, at most 5; `known` counts `result.lessons` entries with status `known`, and `total` is their number.
    - `workOn`: up to 3 `topic_mastery` rows with level other than `mastered`, lowest score first, ties broken by `updated_at` descending.
  - `ministry_insights`: `create or replace`, copied from `20261216000000` unchanged except a new key `parentsConnected` (students with a consent on their current link; 1–4 → null).
- Token in SQL: `rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=')` (43 characters). Hash: `encode(extensions.digest(token, 'sha256'), 'hex')`.

- [ ] **Step 1: Write the failing tests** in `parent-links-db.spec.ts`, each with its own test student (and a teacher and class where needed):
  - `my_parent_link creates one link and returns the same token twice` (43 characters, `[A-Za-z0-9_-]`).
  - `a teacher cannot call my_parent_link` → error contains `not_allowed`.
  - `parent_link_state: valid with first name; unknown token invalid`.
  - `confirm_parent rejects blank and 81-character names` → `invalid_name`; `rejects an unknown token` → `invalid_link`.
  - `report needs the consent of that link` (Review Focus 2): a consent from student B's link plus A's token → null; a random uuid → null; the right pair → report with `firstName`.
  - `replacing a link stops the old token and old consent` (Review Focus 1): after `replace_parent_link`, the old token's state is invalid, and the old token with the old consent → null.
  - `a new student's report is all zeros` (Review Focus 3): `weekSeconds 0, streakDays 0, unitsMastered 0, checks [], workOn []`, with `unitsTotal` at least 0.
  - `report counts this week's study and the streak`: insert `study_days` for today and yesterday (service role), giving `weekSeconds` = the sum and `streakDays` = 2.
  - `opening the page state does not connect` (Review Focus 5): after `parent_link_state`, `class_parent_status` → connected false; after `confirm_parent` → true.
  - `class_student_report: own class member ok; other teacher, non-member, removed member → not_allowed` (Review Focus 4).
  - `ministry_insights returns parentsConnected as null or a number ≥ 5`.
  - `anon cannot read parent_links` (`select` returns `[]` with no error).
- [ ] **Step 2:** Run `npx playwright test tests/e2e/parent-links-db.spec.ts --project=desktop --workers=1`. Expected: FAIL (the functions don't exist).
- [ ] **Step 3:** Write the migration. Run `npx supabase db push --dry-run`; expected: only `20261217000000_parent_links.sql`. **Ask the owner, then push.**
- [ ] **Step 4:** Re-run the tests. Expected: all PASS. Regenerate the types and copy them to teacher. `npm run typecheck` in both apps.
- [ ] **Step 5:** Commit (site, then teacher types): `feat(db): parent links, one-time parent confirmation, shared report, parents connected`.

### Task 3: Parent page `/family/[token]`

**Files:**
- Create: `site/src/app/family/[token]/page.tsx`, `site/src/components/family/confirm-form.tsx` (client), `site/src/components/family/parent-report-view.tsx`, `site/src/components/common/language-links.tsx`, `site/src/server/family.ts`, `site/src/server/actions/family.ts`, `site/src/server/actions/locale.ts`, `site/src/lib/parent-report.ts` (type `ParentReport` plus pure helpers)
- Modify: `site/next.config.ts` (headers for `/family/:path*`), `site/messages/{en,fr,mfe}.json` (`family.*`)
- Test: `site/tests/e2e/family.spec.ts`

**Interfaces:**
- Consumes Task 2: `parent_link_state`, `confirm_parent`, `parent_report_by_token`.
- Produces: `ParentReport` type; `formatStudyTime(seconds): {hours, minutes}` in `src/lib/parent-report.ts`; `familyCookieName(token: string): string` = `"family_" + first 12 hex characters of sha256(token)` in `src/server/family.ts`; server action `confirmParent(formData: {token, parentName})` sets that cookie (`httpOnly`, `secure` in production, `sameSite: "lax"`, `path: "/family/" + token`, 400 days) to the consent id, then redirects to the same page; server action `setPublicLocale(locale)` sets `NEXT_LOCALE`.
- Page states: invalid link → heading "This link doesn't work any more" plus a line saying to ask the child or teacher for a new one; valid with no consent cookie (or a rejected one) → confirmation form with the label "Your name" and the checkbox "I am {firstName}'s parent or guardian" (or "this student's" when there is no first name), button "Show progress"; confirmed → report. The report sections are "This week" (time and streak), "Units mastered" ("{n} of {total}"), "Starting checks" ("Already knew {known} of {total} lessons"), "Topics to work on", and "Chats stay private" (always shown), plus a privacy link. An empty section says "Nothing yet".

- [ ] **Step 1: Write the failing tests** in `family.spec.ts` (each makes a student; gets the token with service role via `my_parent_link` called as that student through `signedInClient`):
  - `an unknown link says it doesn't work` (status 200; heading text).
  - `first visit asks the parent to confirm, then shows the report`: the first name appears in the checkbox label; submitting with a blank name shows an error; submitting with a name shows the "This week" heading.
  - `a second visit goes straight to the report`.
  - `the report never shows chat text`: insert a chat message with a unique marker for the student (service role); the marker is not on the page.
  - `a replaced link stops working, even with the old cookie` (Review Focus 1).
  - `a new student sees "Nothing yet", not an error` (Review Focus 3).
  - `parent page has no WCAG A/AA violations and fits 360 px` (both projects; axe on the confirm step and on the report).
  - `parent page is not indexed and sends no referrer`: response headers include `referrer-policy: no-referrer` and `cache-control` containing `no-store`; the page has `meta[name=robots]` containing `noindex`.
  - `the language links switch to French`.
- [ ] **Step 2:** Run `npx playwright test tests/e2e/family.spec.ts`. Expected: FAIL (404).
- [ ] **Step 3:** Implement, using the anon server client (`createClient`); no service role. Unit titles go through `localized()`.
- [ ] **Step 4:** Re-run. Expected: PASS. Run `npx eslint src tests`, `npm run typecheck` and `npm run build`; take a 360 px screenshot of both states and look at it.
- [ ] **Step 5:** Commit: `feat(family): parent progress page with one-time confirmation`.

### Task 4: Student side — Progress card, Settings section, privacy notice

**Files:**
- Create: `site/src/components/family/parent-link-card.tsx`, `site/src/components/family/parent-link-settings.tsx` (client: copy, WhatsApp, replace with a confirmation dialog), `site/src/lib/whatsapp.ts`
- Modify: `site/src/app/(app)/(shell)/progress/page.tsx`, `site/src/app/(app)/(shell)/settings/page.tsx`, `site/src/app/privacy/page.tsx`, `site/src/server/actions/family.ts` (add `replaceParentLink()`), `site/messages/{en,fr,mfe}.json`
- Test: `site/tests/e2e/family-student.spec.ts`, plus `site/tests/e2e/family-logic.spec.ts`

**Interfaces:**
- Consumes Task 2: `my_parent_link`, `replace_parent_link`.
- Produces: `whatsappUrl(text: string): string` = `"https://wa.me/?text=" + encodeURIComponent(text)`; `familyUrl(siteUrl: string, token: string): string` (no double slash). The site URL comes from `NEXT_PUBLIC_SITE_URL`, or the request origin when that is empty.
- Card copy: title "My parent's view"; body "Your parent sees your study time, units mastered and topics to work on. Never your chats."; button "Send to my parent on WhatsApp". The message is a single line in the student's language with the link.
- Privacy page: a new section "Your parents" with 3 items: every student has a private parent link showing their progress, never chats; a teacher can send it to a parent; the student can replace it at any time, and the old one stops working.

- [ ] **Step 1: Write the failing tests:**
  - logic: `whatsappUrl encodes spaces, accents and the link`; `familyUrl joins without a double slash`.
  - e2e: `Progress page shows the parent card with a WhatsApp link holding the family URL` (`href` starts with `https://wa.me/?text=` and its decoded text contains `/family/`).
  - e2e: `Settings shows the link, and replacing it changes the token and kills the old one`.
  - e2e: `Settings lists a confirmed parent by name` (confirm through the page first).
  - e2e: `privacy page has a "Your parents" section`.
  - e2e: axe on Progress and Settings at 360 px.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Re-run. Expected: PASS. Also run `progress.spec.ts`, `settings*.spec.ts` and `public.spec.ts` (no regressions), plus lint, typecheck and build.
- [ ] **Step 5:** Commit: `feat(family): share and replace the parent link from Progress and Settings`.

### Task 5: Teacher app — Parent column and WhatsApp report

**Files:**
- Create: `teacher/src/lib/parent-report.ts` (the same `ParentReport` type as site, plus `weeklyReportText(r: ParentReport, link: string, t: (key, values) => string, locale): string`), `teacher/src/components/classes/send-report-button.tsx`, `teacher/src/server/actions/report.ts` (`getStudentReport(classId, studentId)` → `{text, whatsappUrl}` via `class_student_report`)
- Modify: `teacher/src/app/classes/[id]/page.tsx` (Parent column via `class_parent_status`, one call for the whole class; a button per row), `teacher/.env.example` (`STUDENT_SITE_URL=`), `teacher/messages/{en,fr,mfe}.json`, `teacher/README.md` (the env var)
- Test: `teacher/tests/e2e/classes.spec.ts` (add), `teacher/tests/e2e/report-logic.spec.ts`

**Interfaces:**
- Consumes Task 2: `class_student_report`, `class_parent_status`.
- The button works as a client component: on click it calls `getStudentReport`, then opens `whatsappUrl` in a new tab. The report is built only when the teacher asks, so the page stays fast.
- Report text: at most 6 short lines, in the teacher's UI language: name and week; study time and streak; units mastered; up to 2 topics to work on; the link; the "chats stay private" line. Nothing else.

- [ ] **Step 1: Write the failing tests:**
  - logic: `weeklyReportText includes time, streak, units and the link, and at most 6 lines`; `weeklyReportText for a new student says nothing yet and still includes the link`.
  - e2e: `class page shows "Not connected yet", then "Connected" after the parent confirms` (confirm through `confirm_parent` with the service role, calling as anon).
  - e2e: `Send report opens WhatsApp with the student's link` (intercept `window.open` or read the returned URL; the decoded text contains `/family/` and the student's first name).
  - e2e: axe on the class page with the new column at 360 px.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Re-run `classes.spec.ts` and `report-logic.spec.ts` on both projects with `--workers=1`. Expected: PASS. Then lint, typecheck and build.
- [ ] **Step 5:** Commit: `feat(classes): parent status and WhatsApp weekly report per student`.

### Task 6: Ministry tile

**Files:**
- Modify: `teacher/src/lib/insights.ts` (`parentsConnected: number | null` on `Insights`), `teacher/src/app/admin/page.tsx` (tile "Parents connected" next to "Active students"; null → "Not shown" with the note), `teacher/messages/{en,fr,mfe}.json`
- Test: `teacher/tests/e2e/admin-overview.spec.ts`

- [ ] **Step 1:** Test: `shows the parents connected tile` (the group "Parents connected" shows "Not shown" or a number ≥ 5). Run: FAIL.
- [ ] **Step 2:** Implement. Re-run `admin-overview.spec.ts` on both projects with `--workers=1`. Expected: PASS.
- [ ] **Step 3:** Commit: `feat(admin): parents connected on the Ministry page`.

### Task 7: Final review and fixes

- [ ] Run the full suite in both apps; failures must be explained (the only known non-code failures are tests that need AI credit).
- [ ] Final whole-branch review by a fresh reviewer on the most capable model (spec, this plan, Review Focus, ledger rulings). One fix pass, each fix tested first.

### Task 8: Go live (owner steps; ask before each)

- [ ] Ask the owner, then merge and push site `main`; check that the deployment is in `bom1`, `/api/health` is ok, and the schedule exists.
- [ ] Set `STUDENT_SITE_URL=https://site-eight-amber-80.vercel.app` in the mykpt-teacher Vercel project (production) — owner or me with OK. Then ask, merge and push teacher `main`.
- [ ] Live walkthrough on a phone: student shares → parent confirms → teacher sees Connected and sends a report → Ministry tile.
- [ ] Update the executive document "myKPT: what it does and how it works": teachers see a weekly summary per student (not a full progress view), and add the parent page.
