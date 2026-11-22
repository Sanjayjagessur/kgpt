# Starting check and learning plan: design

Status: updated with the product owner's decisions (2026-11-22), waiting for final approval. No code written yet.

## 1. Intent

When a student starts a unit (a topic) for the first time, they take a short starting check. From the result, the platform tells the student where they stand, builds a personal learning plan for the unit, and the AI (unit page, lessons and tutor chat) follows that plan to get the student through the unit.

Why: students arrive with different prior knowledge. Some have gaps from earlier topics that will make this unit hard; others already know part of it and get bored. One path for everyone serves neither group.

### Decisions made by the product owner
- The check is **required** before a student can start a unit's lessons.
- It runs **for every unit**.
- A student can **retake the check** and **reset their plan**.
- **Parents can see the result.**

### Goals
- A check short enough that students don't mind it (about 3 to 5 minutes).
- A result that is encouraging and specific: what you already know, what you'll learn, what to refresh first.
- A plan that changes the order and emphasis of the unit, and the tutor's approach, for each student.
- The plan updates as the student works, instead of being fixed by one short check.

### Non-goals
- Generating different lesson content per student. Lessons stay shared, generated once per lesson and language (cost control).
- "Learning styles" (visual, auditory and so on). We adapt to prior knowledge, pace and mistakes only.
- Teacher views. That's the separate teacher app later; the data model leaves room for it.

### Anti-goals (failure even if it works)
- The check feels like an exam or a grade. No marks out of 100, no "below level", no rankings.
- Students learn to rush or guess through the check to get past the gate.
- Students' progress or mastery is lost by a retake or reset.
- A strong student is forced through lessons they clearly already know with no way to show it.

## 2. Student experience

### 2.1 Opening a unit for the first time
The unit page shows the unit title and summary as now, then a single card in place of the "Start" button:

> **Before you start: a quick check**
> {count} questions, about {minutes} minutes. It's not a test. It shows what you already know, so your plan skips what you don't need.
> [Start the check]

(The count is the real number of questions, from 2.2; minutes is about half a minute per question, rounded up.)

The lesson list is visible but locked (greyed out with a lock icon), so the student can see what's coming.

**Where the gate is enforced.** Hiding the lessons on the unit page is not enough: students also reach lessons from the continue card, the command menu, bookmarks, notes and unit chips in tutor chat. The gate is checked on the server:
- the lesson page (`/learn/[subject]/[unitId]/[lessonId]`) redirects to the unit page while the check isn't done;
- `POST /api/lessons/[lessonId]/content` refuses to generate (no AI cost before the check);
- lesson completion (`recordLessonCompletion`) is refused for a gated unit.

The unit's revision pages (summary, flashcards, quiz, exam) are **not** gated. *(My call: revision is something students use before tests, possibly for a unit taught in class but not studied here yet; blocking it adds friction without helping the plan.)*

**Students already partway through a unit** when this ships (any lesson in progress or completed) are not blocked. They see an optional "Take the check to get your plan" card. *(My call: blocking students mid-unit would feel like a bug.)*

### 2.2 The check
- One question per screen, progress dots at the top, same card style as the revision quiz.
- Multiple choice with 4 options **plus "I don't know yet"**. Choosing it is normal and encouraged: the intro says "If you haven't learnt it, choose 'I don't know yet'. Guessing makes your plan worse." This stops guessing, which matters more here than anywhere else.
- No feedback during the check (no right or wrong per question). The result comes at the end.
- Questions cover, **8 at most in total**:
  - **This unit:** one question per lesson, from that lesson's objectives, for at most 6 lessons. In a unit with more than 6 lessons, the AI combines neighbouring lessons into one question each, and each question records which lessons it covers.
  - **Earlier skills:** two questions on skills the unit depends on (for example, rearranging formulas before a forces unit). The AI chooses these when it writes the check.
- The browser only ever receives the question and its options, never the correct option (see section 5).
- The student can leave and come back; answers so far are kept.

### 2.3 The result ("Where you are")
Shown straight after the last answer. No score out of 100. Three groups:

- **You already know** (lessons where the check showed it): "Nice, you can do a quick check to skip these."
- **You'll learn** (lessons to study).
- **Refresh first** (earlier skills that showed a gap): "These will make the unit easier."

Below that, a short encouraging sentence written by the AI from the answers (for example, "You're confident with speed and distance, so we'll start straight at acceleration."), then **[See my plan]**.

### 2.4 The learning plan
Shown on the unit page from then on, replacing the plain lesson list. The plan is an ordered list of steps; each step is one of:

| Step | What the student does | Done when |
|---|---|---|
| **Refresher** | A short tutor chat on one earlier skill, started with the skill already set as the topic | The student taps "I've got it" (on the chat and on the plan) |
| **Learn** | The normal lesson | Lesson completed (as now) |
| **Quick check** (lessons they already know) | Only the lesson's check-your-understanding questions, without reading the lesson | Score of 80 or more → lesson completed; below that it becomes a **Learn** step |
| **Practice with the tutor** | A tutor chat on a lesson they found hard, in Practice mode | Added automatically, see 2.5; the student taps "I've got it" |

*(My call: tutor-chat steps are completed by the student, not detected automatically. Nothing marks answers in chat today; detecting it would need the tutor to emit a hidden marker the server parses, which is more work and easy to get wrong. It can be added later.)*

**Quick check scoring** uses the lesson's existing check questions and the existing `scoreAnswers` rules: multiple choice is marked on the server; short answers are self-assessed against the model answer, as in lessons today. Because short answers are self-assessed, a Quick check needs **every multiple-choice question right and an overall 80 or more** to complete the lesson. *(My call: stops a student skipping a lesson by ticking their own short answers.)*

A Quick check uses the lesson's stored content, so the first Quick check on a lesson whose content hasn't been generated yet triggers that generation (the same shared, once-per-lesson cost as opening the lesson).
| **Revise** | The unit's revision quiz (exists already) | Quiz completed |

A "Your plan" card at the top shows the next step with one big button, plus the plan's one-line approach ("We'll go step by step with extra worked examples.").

Lessons stay openable in any order; the plan suggests, it doesn't lock. *(My call: only the check is required. Locking lessons after it would frustrate students who want to look ahead.)*

### 2.5 The plan updates as they go
Rule-based updates, no AI call:
- A lesson check score **below 60** adds a **Practice with the tutor** step for that lesson right after it.
- A **Quick check** below 80 turns into a **Learn** step.
- A step completed out of order is marked done wherever it is.
- When every step is done, the unit's mastery is worked out exactly as today (`refreshMasteryForUnit`) and the existing "unit mastered" moment appears.

### 2.6 Retake and reset
On the unit page, under the plan, a small "Plan options" menu:
- **Retake the check:** a fresh attempt with the same questions in a new order. It builds a new result and plan. Lessons already completed stay completed and are left out of the new plan.
- **Reset my plan:** rebuilds the plan from the latest check, undoing the automatic changes (added practice steps, quick checks that turned into Learn steps). Lesson progress and mastery are **not** touched.

Neither action deletes progress or mastery (product owner decision); there's no "start the unit again from zero".

Retakes are limited to 3 per unit per day (simple anti-spam; each retake costs one AI call for the plan).

## 3. How the AI follows the plan

### 3.1 Tutor chat
- Chats started from a plan step ("Refresher", "Practice with the tutor") or from a new **"Ask the tutor about this lesson"** button on lesson pages are linked to the unit (new `chats.unit_id`).
- For these chats, the tutor's context gets a short plan block: where the student stands, the current step, the approach, and earlier skills to watch. It's added after the cached part of the prompt, like the syllabus extracts.
- For a Refresher or Practice step, the chat opens with the topic already set, and the tutor starts by asking a question (following the existing "guide, don't give answers" rules).
- The existing "stay on topic" rule then uses the unit and step as the topic under study.

### 3.2 Strategy the plan sets
The plan includes a **support level** chosen from the check, which the tutor and the plan steps use:
- **Extra support:** more worked examples before practice, smaller steps, gentler hints.
- **Standard:** as today.
- **Stretch:** fewer worked examples, harder follow-up questions, "explain why" questions earlier.

This is a text instruction to the tutor, not separate content.

## 4. Parents

Parents today have no account and no progress view; the only parent page is the one-off billing invite link (`/parent/[token]`).

**Decided:** parents get a **private progress link**, created automatically when a parent gives consent. **Students cannot turn it off.** No parent account and no sign-in, consistent with how parents are handled today.

**Linking a parent (works whether payments are on or off).** Today a parent can only consent on the payment invite page, which shows "not configured" while `BILLING_ENABLED` is off, so no parent could be linked during the pilot. So:
- Settings gets **"Link a parent"**, always available. It creates a parent invite (existing `createParentInvite`, same 7-day link) that the student sends to their parent.
- The parent page (`/parent/[token]`) gets a consent step that works without payment: the parent enters their name and agrees, which writes `parent_consents` (existing `recordParentConsent`). When payments are on, checkout follows as today.
- On consent, the server creates the parent's **progress link** (new token, stored hashed) and shows it once on the page with "Bookmark this page to see {name}'s progress". The page then redirects to it.
- The first time a student sees a check result with no parent linked yet, they get a gentle prompt to link one. *(My call: we prompt, but don't block learning until a parent is linked, because some students may not have a parent who can do this.)*

**The progress link.**
- Long-lived (no expiry). Only the parent can manage it: the progress page has "Get a new link" (the old one stops working, for a link that was shared by mistake) and "Stop seeing progress".
- Students can't revoke it or hide results. Settings shows the student which parents are linked ("Your parent {name} can see your check results and plan progress"), so it's never hidden from them. *(My call: being open with the student about what parents see.)*
- Removing a parent link the student disagrees with goes through support, not the app.
- The page is read-only: for each unit with a check, the date, the "Where you are" groups (already know / learning / refresh first), plan progress (steps done of total) and mastery. Written for parents, in the parent's chosen language.
- It never shows chats, notes, answers to individual questions or anything the student typed.

## 5. Data

All new tables have RLS; students read only their own rows; every write that affects results or plans is server-side (service role), following the project rules.

- **`unit_checks`** (shared, one per unit and language): `unit_id`, `locale`, `questions` jsonb (each with: prompt, 4 options, correct option, the lesson positions it covers or a `prerequisite` label, short explanation for the plan), `model`, `generated_at`. Generated on first need, like the revision quiz bank (`ensureRevisionContent` pattern, de-duplicated). Language subjects use `contentLocale()`. **No student read policy:** only the service role reads it. The server sends questions to the browser with the correct options removed, so the answers can't be read with the public key.
- **`check_attempts`** (per student): `id`, `user_id`, `unit_id`, `answers` jsonb (option index or "don't know"), `started_at`, `completed_at`, `result` jsonb (per lesson: known / learn; per prerequisite: ok / refresh). Marked on the server from the stored correct options; never trusted from the browser.
- **`learning_plans`** (per student and unit, one active): `user_id`, `unit_id`, `attempt_id`, `support_level`, `summary` (student sentence), `approach` (one line), `parent_summary`, `steps` jsonb (ordered: kind, lesson_id or prerequisite label, status), `created_at`, `updated_at`. Replaced on retake or reset; the old row is kept with `replaced_at` (history for parents and the future teacher app).
- **`learning_plan_tutor_notes`** (server-only): `plan_id`, `notes`. The instructions for the tutor are internal AI instructions, which must never reach students, so they live in a separate table with **no** student policy; only the service role reads them when building the tutor request.
- **`progress_shares`**: `id`, `student_id`, `consent_id` (the parent consent that created it), `token_hash`, `created_at`, `revoked_at`. Written and read only by the server (the parent isn't signed in). Students can read a limited view of their own rows (parent name, created date, active or not) for the Settings notice, but have no update or delete policy, so they can't revoke it.
- **`chats.unit_id`**: nullable column, set server-side when a chat starts from a unit.

## 6. AI calls and cost

| Call | When | Model | Shared? |
|---|---|---|---|
| Write the check | First time any student opens the unit in that language | main (Sonnet) | Yes, once per unit and language, like quiz banks |
| Mark the check | Every attempt | No AI (compared with stored answers) | — |
| Write the plan | After each check or reset | main, low effort, structured output | No: one per student per unit |
| Tutor chat with plan | As today | main | — |

The new per-student cost is one short structured call per unit started (plus retakes and resets). Quick checks can trigger lesson generation earlier than today (see 2.4), but that is the same shared cost per lesson, not extra. Plan writing goes through `consumeAiQuota()`. Plan updates during the unit are rule-based (no AI).

If the plan call fails, the student gets a **default plan** built by rules from the result (refreshers first, Quick check for known lessons, Learn for the rest, then Revise) and can continue. The AI-written sentences are filled in on the next visit.

## 7. Safety and wording
- All UI text in `en`, `fr` and `mfe` (Kreol wording needs native review), through next-intl.
- Plan text the AI writes goes through the existing moderation of AI output before it's stored.
- Wording rules for the AI: encouraging, specific, never a grade, a level or a comparison with other students; for Grades 7 to 9, simpler words.
- Mobile first (360px), touch targets 40px or more, axe checks pass, reduced-motion respected.

## 8. Build stages
Each stage ships on its own and is tested (lint, type check, build, Playwright on mobile and desktop, screenshots).

1. **Check and result:** tables, check generation, the check flow, marking, the "Where you are" screen, required gate on new units, retake.
2. **Plan:** plan generation (with rule-based fallback), plan card on the unit page, Quick check steps, rule-based updates, reset.
3. **Tutor follows the plan:** `chats.unit_id`, "Ask the tutor about this lesson", Refresher and Practice steps, plan block in the tutor context, support levels.
4. **Parents:** "Link a parent" in Settings, consent step without payment, progress link created on consent, read-only parent progress page (renew or stop by the parent), linked-parents notice for the student, prompt after the first check result.

## 9. Product owner decisions (2026-11-22)
1. **Parent visibility:** a parent who gives consent gets the progress link automatically; students cannot stop parents seeing results (section 4).
2. **Parent access method:** a private link, no parent accounts (section 4).
3. **Reset:** rebuilds the plan and keeps progress and mastery; there's no "start from zero" (section 2.6).

## 10. Calls I made (please check)
- Students already partway through a unit aren't blocked by the check (2.1).
- The gate is enforced on the server (lesson page, lesson generation, lesson completion); revision pages aren't gated (2.1).
- At most 8 check questions; units with more than 6 lessons get combined questions (2.2).
- Tutor-chat steps are completed by the student tapping "I've got it" (2.4).
- A Quick check needs all multiple choice right and 80 or more overall (2.4).
- Check answers and tutor notes are server-only (5).
- "Link a parent" works with payments off; the parent consents and gets a progress link with no expiry (4).
- Students are prompted, not forced, to link a parent (4).
- Only the parent can renew or stop their progress link; students see which parents are linked (4).
- "I don't know yet" option and no per-question feedback during the check (2.2).
- No score out of 100 on the result (2.3).
- Lessons stay open in any order after the check; the plan suggests (2.4).
- Thresholds: 80 to pass a Quick check (same as the mastery threshold), below 60 adds tutor practice (2.4, 2.5).
- Retakes limited to 3 per unit per day (2.6).
- Plan updates during the unit are rule-based, not AI (2.5, 6).
- The tutor gets the plan only in chats linked to a unit (3.1).
