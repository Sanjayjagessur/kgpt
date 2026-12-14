# Ministry landing page: usage and app health — design

Date: 2026-12-13. Status: draft, awaiting owner approval.
Related: `2026-12-13-teacher-app-plan.md` (teacher/Ministry app phases), teacher repo `../teacher`.

## Why

Education officers at the Ministry open the Ministry landing page (`teacher/src/app/admin/page.tsx`, today a few totals and a weekly-active chart) to see whether schools are taking up myKPT, how students use it, and whether the service is healthy, and then report upward. They need to be able to tell their superiors three things about the service: **it is up, it is fast, and its cost is under control**, plus uptake by school, when it is busiest and which topics students study.

## Who

All Ministry staff (`ministry_admin` role). **Everyone sees the whole country**; no zone-restricted officers.

## Goals

1. **App health strip** at the top of the page:
   - **Up**: is the app working now, and the share of the last 30 days it was working.
   - **Fast**: how long the tutor takes to start answering (typical value over the period), and the share of tutor replies that failed.
   - **Cost**: AI cost this month in **Mauritian rupees**, shown against last month and as cost per active student. No budget exists yet; when the Ministry sets one, a budget comparison is added (not in this work).
2. **Totals**: active students, schools using myKPT, teachers, classes (existing tiles stay; pending-applications tile stays).
3. **Schools using myKPT most**: active students per school, with the school's zone; a "see all schools" list sorted by activity.
4. **Busiest hours**: activity by hour of day (and by day of week), with the peak named in words.
5. **Most-studied topics** (by tutor questions and lessons opened) and **where students struggle** (weak topic scores).
6. **Period picker** (e.g. last 7 days / last 30 days / this term) that drives every section.
7. **Download PDF**: the page as a report for the chosen period, with the date and time it was made at the top.

Layout: **one long page** (owner chose mockup A over a summary-plus-tabs layout): health strip, totals, schools, busiest hours, topics. The PDF is the same content.

## Non-goals

- No student names, no per-student data, **never chat content** for Ministry staff. Aggregates only.
- No zone-level access control.
- No budget, alerts or emails to officers. Technical alerts for the owner are separate (reliability batch).
- No live exchange-rate feed.

## Anti-goals (a failure even if it works)

- A number that lets an officer identify a single student (small groups must be hidden).
- Numbers that look precise but are wrong or silently partial, e.g. "schools using it" counting only students in classes without saying so, or cost missing mock-exam calls without saying so.
- Slowing down the student app to collect any of this.

## What exists today (from the code, 2026-12-13)

- `profiles.school_id` exists and links to `schools` (placeholder test schools until the Ministry sends the official list). Only teachers get it (on approval); **students never have it set**.
- `classes.school_id` and `class_members` exist.
- `chat_messages.created_at` has exact times; `chat_messages.unit_id` (assistant replies) and `chats.subject_id` tag topics.
- `lesson_progress` stores only `last_viewed_at` / `completed_at` per student and lesson (latest view, not each view). `study_days` stores seconds per student per **day** (no hour). `topic_mastery` stores score per student and unit.
- `ai_usage` counts requests per student per rate-limit window, **no tokens**. The tutor route (`site/src/app/api/chat/route.ts`) reads input/cache/output tokens per reply but only writes them to server logs (`tutor_usage`). Mock exam generation and marking also only log tokens.
- No health route, no stored error counts, no up-time record. `moderation_events` counts safety-filter blocks.
- `ministry_overview()` is a `security definer` function returning aggregates to `ministry_admin`; this is the pattern to extend.

## Decided by the owner

- Students **pick their school when they sign up** to myKPT, from the same `schools` list teachers use.
- Health means: up, fast, cost under control.
- Cost in **rupees**; no budget yet.
- PDF download for reports.
- Whole country for every officer.
- Layout A (one long page).
- **Up-time via UptimeRobot** (free plan, checks every 5 minutes). The owner creates the account; the dashboard reads its results through UptimeRobot's read-only API key (a server-side secret, never sent to the browser). This takes over the health-check route from the pending reliability batch (`/api/health` with database check; a separate lightweight tutor check). The once-a-day Vercel keep-alive cron is no longer needed, because UptimeRobot's checks keep the database awake.
- **Student school picker waits for the Ministry's official school list.** Build it, but keep it switched off in production until the real list replaces the placeholder schools. Until then the schools section of the dashboard says it is waiting for the official list and shows school uptake from teachers and classes only, labelled as such.
- **Privacy wording is updated before students are asked for their school**: the student privacy page (`site/src/app/privacy`, `privacy` keys in `messages/*.json`) says the school is collected, why (Ministry sees totals per school, never individual students), and who sees it. Claude drafts it in en/fr/mfe; the owner reviews it (Kreol needs native review). It ships with the picker or before it.

## New data that must start being recorded

1. **Student school**: school picker in student onboarding (`site/src/app/(app)/onboarding`, `onboarding-flow.tsx`) writing `profiles.school_id`.
2. **AI usage per call**: for every AI call (tutor replies, chat titles, mock paper generation, mock marking, any other model call) save time, kind of call, model, input / cache-read / cache-write / output tokens, how long until the first text (tutor), total duration, and whether it failed. No content, no student identity needed beyond what is required for counting active students (builder's call whether to store user id; if stored, Ministry functions must only return aggregates).
3. **Lesson activity by hour**: a record per lesson view (or per study session) with its time, so busiest hours covers lessons, not just the tutor.
4. **Up-time record**: kept by UptimeRobot (see decisions below); we read it rather than store it.

Numbers before recording starts are unavailable: the page must say "recorded since <date>" rather than show zeros as if they were real.

## Builder's calls (Claude's suggestions, not owner decisions)

- **Existing students** without a school are asked once, next time they open the app; they can't skip forever, but the dashboard shows "school not given" as its own group meanwhile.
- **Rupee conversion**: a dollar-to-rupee rate stored in the database that the owner updates by hand (script or Ministry-only setting), with the rate and its date shown in small text under the cost.
- **Cost calculation**: tokens × the model's published per-token prices, kept in one place in code. Cost per active student = month's cost ÷ students active that month.
- **Small-group hiding**: any school, hour bucket or topic count based on fewer than 5 students shows "fewer than 5".
- **Topics**: ranked by tutor replies tagged to a unit plus lesson views in that unit; "where students struggle" = units with the lowest average `topic_mastery` score among units with at least 5 students.
- **Group schools by zone** in the schools list.
- **Health signals colour**: up/fast shown green / amber / red with plain words, not just colour.
- All queries through new or extended `security definer` functions that check `ministry_admin`; migrations only in `site/supabase/migrations`; owner OK before `supabase db push` (see teacher `CLAUDE.md`).
- All text in en / fr / mfe; Kreol needs native review.

- **What "up" covers**: three checks, each shown: the student site loads, the database answers, the tutor (Claude API) answers. "Up" in the strip is green only when all three are fine; "site up, tutor down" (e.g. API credit run out) shows amber with words saying which part is down.
- **Thresholds**: up over the period: green ≥ 99.5%, amber 98–99.5%, red < 98%. Tutor time to first text (median): green ≤ 3 s, amber ≤ 6 s, red > 6 s. Failed replies: green ≤ 1%, amber ≤ 5%, red > 5%.
- **What counts as a failed tutor reply**: an error on our side or the AI service's (exceptions, API errors, timeouts, empty replies). Not failures: replies blocked by the safety filter, requests refused by the usage limit, replies stopped because the student closed the page. These are recorded as separate outcomes in the AI-usage table; safety blocks may be shown as their own count.
- **AI-usage records carry no user id.** Cost per active student uses active-student counts from existing tables (`study_days`, `chat_messages`).
- **Student school picker** includes "my school isn't listed" and "I'm not at a school" (e.g. private candidate); both count as their own groups on the dashboard.

## Left to the builder

- Table shapes, indexes, the exact period options, chart components, how the PDF is produced (print stylesheet vs generated file), mobile layout at 360px, how the "fast" number is summarised (median is suggested).
