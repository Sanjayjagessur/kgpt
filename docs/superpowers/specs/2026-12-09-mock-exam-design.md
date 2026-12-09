# Mock exam mode (NCE Mathematics, Grade 9): design

Status: approved by the product owner on 2026-12-09. Testers use the live site, so `MOCK_EXAMS_ENABLED` will be turned on in Vercel production after the live checks in §8 (push and db push still need the owner's OK).

## 1. Intent

A Grade 9 student can sit a full, timed mock of the NCE Mathematics paper, laid out like the real one, and get it marked. They can sit it on screen, or download it, work on paper, and upload photos of their pages for the AI to mark.

Why: every local paid rival (TopKlas, ERB Atoms) sells past papers and mocks with marking, and it was the first item in the competitor analysis of 9 December 2026. Students preparing for the NCE need practice under real conditions, not only unit-by-unit questions.

### Decisions made by the product owner
- **A full timed paper like the real NCE, then marks.**
- **Two ways to sit it:** on screen, or download the paper, work on it by hand, and upload it for the AI to mark.
- **Papers are written by the AI in the NCE style.** The owner may upload real papers later; not in scope now.
- **A fresh paper each time** a student starts a mock (no shared pool).
- **The paper is always in English**, like the real NCE.
- **Start with Mathematics, Grade 9 only.** Other subjects come after this works end to end.
- **Nothing that works today may break.** We are in a testing phase.

### Goals
- A paper a Grade 9 teacher would recognise as NCE Maths: same length, timing, question types, difficulty ramp and mark conventions.
- Marking that follows the mark scheme, gives method marks for working, and explains every lost mark.
- A result with the NCE grade (1 to 7) and the units to revise.
- Handwritten work from phone photos is marked fairly. When the AI can't read something it says so, instead of marking it wrong.

### Non-goals
- Other subjects or grades (later, using the formats in §2.3).
- Real past papers (later, when the owner supplies them).
- Teacher or parent views of mock results.
- Changing unit mastery, the Today plan or streaks from mock results (see §6.3).

### Anti-goals (failure even if it works)
- A mark scheme with wrong answers, so students lose marks for correct work.
- Students can see the mark scheme or answers before submitting.
- A correct handwritten answer gets 0 because the photo was hard to read, with no warning.
- Anything existing stops working: chat, lessons, revision, the starting check, billing, sign-in.

## 2. The real NCE Mathematics paper

### 2.1 Sources (all from the Mauritius Examinations Syndicate, mes.govmu.org)
- NCE Mathematics (N510) specimen paper and explanatory notes, "5. Paper Description".
- NCE 2025 Mathematics question paper (front page and structure checked).
- Final timetable, NCE Assessment 2026 (N510 Mathematics, 2h, Friday 16 October 2026).

### 2.2 Format to copy
- **2 hours, 100 marks, answer ALL questions.** The 2025 paper had 31 questions on 23 pages.
- **Calculators must NOT be used.** Geometrical instruments are allowed. "Diagrams are not drawn to scale unless otherwise stated."
- Candidates answer on the question paper, with working shown in the spaces provided. Marks are shown in brackets `[n]` at the end of each question or part. Answer lines look like `Answer: ........ [1]`, sometimes with units (`Answer: ........ cm [2]`).
- The difficulty rises through the paper and within sub-questions: **about 50% basic, 20% intermediate, 30% proficient**.
- **Question types** (specimen §5.1):
  - **Multiple choice:** 10 one-mark items, four options, one correct, basic level.
  - **One-mark short answers:** basic concepts and skills from the Mathematics TLS Grades 7 to 9.
  - **Short answers worth more than 1 mark.** With two or more parts, one mark per part. With one part, all marks for the correct answer; for a wrong answer, partial marks for correct method or working.
  - **Structured or long answers:** working must be shown; "omission of essential working may result in loss of marks".
- **Grades** (same for every NCE subject): 1 = 85+, 2 = 75–84, 3 = 65–74, 4 = 55–64, 5 = 45–54, 6 = 35–44, 7 = below 35.

### 2.3 Other subjects (for later, not built now)
Recorded from the MES specimens so the next subjects don't need the research again: English and French 2h15, 100 marks, 10 fixed questions (15/5/10/5/5/5/10/20/15/10). Biology, Chemistry and Physics 45 minutes and 50 marks each. ICT 1h45, 100 marks, Sections A and B. Social and Modern Studies 2h, 2 × 50 marks. BEE 2h, Section A 65 marks and Section B (accounting) 35 marks. Kreol Morisien 2h15, 100 marks. MES notes the format "is not fixed"; check the latest real paper before building each one.

## 3. Student experience

### 3.1 Where it lives
In **Revision**, on the Mathematics subject page, for students whose profile grade is 9 and who study Mathematics: a card reading **"NCE Mathematics mock exam · 2 hours · 100 marks · no calculator"** with a **Start a mock** button. Below it, the student's past mocks (date, mode, score, grade). *(My call: Revision is where exam practice already lives.)*

Students in other grades don't see the card, and the mock pages refuse them on the server.

### 3.2 Starting
The student chooses **On screen** or **On paper**, and sees what they need: a pen, a ruler and geometrical instruments, no calculator, 2 hours. Then the paper is written. That takes a while, so show a waiting screen ("Writing your paper…") that survives a page refresh: the attempt exists as soon as the student presses Start. If writing fails, the student is told and the attempt is not counted against the daily limit.

### 3.3 On screen
- The timer starts when the paper is first shown, not when the student pressed Start. The start time and deadline are stored on the server, so refreshing, closing the tab or changing device doesn't reset them.
- All questions on one scrolling page in paper order, each with its marks `[n]`. A sticky bar shows the time left and the number answered.
- Multiple choice: tap an option. Other answers: a text box for the final answer, plus a "working" box for multi-mark questions. Both accept the existing maths input used in chat.
- Every answer saves as it is typed (debounced), so nothing is lost if the connection drops.
- **Submit** asks for confirmation if questions are unanswered. When time runs out the paper submits itself. If the student was away when the time ran out, whatever was saved by the deadline is marked. Saves arriving after the deadline plus a 2-minute grace period are refused. *(My call: the grace period covers slow networks.)*

### 3.4 On paper
- **Download paper** opens a print layout of the same paper: A4, cover page with the NCE-style instructions, numbered questions, answer lines and working space, marks in brackets, figures drawn, and no question split across pages. The student prints it or saves it as a PDF from the browser's print dialog. *(My call: this reuses our maths and figure rendering and adds no new library. Saving as a PDF from the print dialog works in Chrome on Android and from the share sheet on iPhone; check both.)*
- The page footer shows "myKPT mock · not an official MES paper".
- A 2-hour timer is optional: **Start timer** shows a countdown, but nothing is enforced. The student can't be watched while working on paper.
- **Upload my answers:** photos (camera or gallery) or one scanned PDF, at most 30 images. File types, size limits and upload path follow the existing chat attachments (`attachments` bucket, `<user_id>/…`). Thumbnails can be reordered and removed before **Submit for marking**.
- Before submitting: "Make sure each page is flat, well lit and readable."
- There is no deadline for uploading on paper; the attempt stays open until it is submitted or abandoned. *(My call.)*

### 3.5 Results
- **Total out of 100 and the NCE grade (1–7)**, with the grade bands shown so the student knows what the next grade needs.
- **For each question:** marks awarded out of available, the student's answer (typed, or the AI's transcription with "read from page n"; no image crops), and a one-line comment on what earned or lost marks. Multiple choice shows the correct option.
- **"Couldn't read" flag:** when the AI cannot read an answer in a photo, the question is marked "Couldn't read: 0 for now", not "wrong". The student can upload a clearer photo of those pages **once**, and only the flagged questions are marked again. *(My call.)*
- **What to revise:** the units with the most marks lost, each linking to that unit's page in Learning and Revision.
- After submission the student can view the paper with the model answers.

### 3.6 Limits
- **2 mocks started per student per day**, stored as a constant. *(My call: each mock is one long writing request and one long marking request. Change the number freely.)*
- Each paper writing and each marking counts as one request against the existing hourly AI limit (`consume_ai_quota`), and needs `hasAiAccess()` like other AI features.
- At most one mock in progress at a time. Starting a new one while another is unsubmitted asks whether to abandon the old one.

## 4. Writing the paper

- Model: `MODELS.main`. The paper is in English whatever the interface language.
- **Inputs:** the official format in §2.2 (put into the system prompt) and the Grade 9 Mathematics units with their lessons and key points, including Grades 7 and 8 Maths unit titles because the NCE covers the Grades 7–9 TLS. Use the same `unitContext` data the revision generator uses, and syllabus extracts where they exist.
- **Output:** structured JSON for each question:
  - number and parts;
  - text, which may contain the existing ```svg / ```plot figure blocks;
  - type: mcq, short or structured;
  - options and the correct option for multiple choice;
  - marks per part;
  - the unit it tests (a real `unit_id` from the list given);
  - level: basic, intermediate or proficient;
  - answer unit (cm, Rs…);
  - mark scheme points per part, including method marks (M1-style "correct method" points) and the final answer;
  - a model answer.
- **Checked on the server before the student sees anything.** The paper is rejected and written once more if any of these fail:
  - the total is exactly 100;
  - there are 10 multiple-choice items, each with 4 options;
  - there are 25 to 35 numbered questions;
  - every part's mark scheme adds up to its marks;
  - the basic/intermediate/proficient split is within ±10 percentage points of 50/20/30;
  - every `unit_id` is a real Grade 7–9 Maths unit.

  If the second paper fails too, the student is told to try again later.
- **Answer check (anti-goal 1).** After a paper passes those checks, a second request solves the paper independently without seeing the mark scheme. Only the questions where its answer disagrees with the mark scheme are written again (keeping their marks, level and unit) and re-checked, for at most two rounds; if any still disagree, the attempt fails as in the step above. The paper is shown only when all answers agree. *(My call, including the two-round cap: it doubles the writing cost, but a wrong mark scheme is the worst failure. Measure the cost while testing and revisit it.)*
- No calculator: numbers must be workable by hand at Grade 9 level, as the real paper does.

## 5. Marking

- **On screen:** one marking request with the paper, the mark scheme and all answers. Multiple choice is marked on the server without AI. The rules follow the existing `markingPrompt`:
  - credit equivalent answers;
  - give method marks only where the scheme allows;
  - award nothing for missing working on a "show working" question when the answer is wrong;
  - marks per point are clamped on the server so a question never exceeds its total.
- **On paper:** the uploaded images go to the marking request in page order, with the paper and mark scheme. For each question the AI returns:
  - the answer it read (transcribed);
  - marks per mark scheme point;
  - a comment;
  - a `readable` flag.

  Questions it couldn't find or read are marked `readable: false` with 0, and shown as "Couldn't read". Multiple choice on paper is read from the photo (circled option), then marked on the server.
- Marking may be split into two or three requests (for example questions 1–15, then 16 onwards) if one request is too slow or too long. The builder decides from measurement.
- Feedback is in English, like the paper. *(My call.)*
- The total and grade are computed on the server from the clamped marks, never taken from the model.

## 6. Data, safety and "nothing breaks"

### 6.1 Data
New tables only. Existing tables are not changed.
- `mock_papers`: the generated paper (student-facing JSON with no answers), subject, grade, model, created_at. The mark scheme and model answers sit in a separate column or table that students cannot read. Follow the server-only pattern used by `unit_checks` / `check_attempts`.
- `mock_attempts`: user_id, paper_id, mode (screen | paper), status (writing | ready | in_progress | submitted | marking | marked | failed | abandoned), started_at, deadline_at, submitted_at, answers (jsonb), upload paths (jsonb), result (jsonb: per-question marks and comments, readable flags), total, grade, remark_used (bool).
- RLS: students read their own attempts. All writes go through server code (server actions and route handlers using the service role), so a student can't set their own deadline or marks. Students can read a paper only through their attempt, and the answers only after submission.
- Uploaded pages go in the existing private `attachments` bucket under `<user_id>/mock/<attempt_id>/`.

### 6.2 Safety
- Uploaded images are screened with the existing `moderate()` before marking, as chat images are.
- Typed answers pass through the existing contact-detail redaction before storage and before reaching the model.
- The paper and the marking are not chat, so off-topic redirects don't apply. Anything unsafe in an upload stops marking and shows the help message as chat does.

### 6.3 Not breaking anything
- New routes, tables, components and prompts only. Existing files change only to add the Revision card, navigation strings and i18n keys.
- Mock results do not write to `topic_mastery`, `study_days`, quizzes or the Today plan in this version, so nothing existing can be affected. Linking mocks to mastery is a later decision.
- **Feature switch:** `MOCK_EXAMS_ENABLED` (off unless set), like `BILLING_ENABLED`. With it off, the card is hidden and the routes return 404. This lets the branch be merged without showing the feature in production until the owner turns it on.
- **Before merging:**
  - lint, typecheck, build and the full existing Playwright suite pass unchanged;
  - new tests pass;
  - the migration is applied only after the owner approves `supabase db push`;
  - no push without the owner's OK.

## 7. Interface strings and languages
- The paper and the marking feedback are English.
- The interface around them (cards, buttons, timer, upload screen, results labels) is in en / fr / mfe like the rest of the app. The Kreol strings need native review before students see them.

## 8. Testing
- Unit tests:
  - paper validation (totals, counts, split, unit ids);
  - grade bands (boundaries 85, 75, 65, 55, 45, 35);
  - mark clamping and totals;
  - deadline and grace logic;
  - the daily limit.
- Playwright, with the AI mocked as existing tests do:
  - on screen: start, answer, refresh mid-exam (timer continues, answers kept), auto-submit at the deadline, results;
  - on paper: print layout renders all questions and figures, upload, results with a "Couldn't read" question, one re-mark;
  - a non-Grade-9 student is refused;
  - feature switch off gives 404.
- Accessibility (axe) on the new pages, at 360 px and 1280 px, light and dark, with screenshots, as in earlier phases.
- **Live checks before turning it on:**
  - generate 5 real papers and have a maths teacher (or the owner) review one against the 2025 paper;
  - mark 3 real handwritten scripts from phone photos, including one deliberately messy page;
  - record writing and marking time and token cost per mock.

## 9. Risks
- **Reading handwriting from phone photos** is the biggest unknown. The live check in §8 decides whether paper mode is good enough to turn on.
- **Generation time.** A 100-mark paper plus the answer check may take minutes. Measure it. If it's too slow, write the paper in sections, or keep one spare paper ready per student so starting is instant.
- **Cost per mock** (writing, answer check, marking with up to 30 images) is higher than any current feature. Add it to the costing report after measuring.
- **Figures.** Geometry questions need accurate diagrams. Questions whose figure fails the existing SVG checks are regenerated without a figure.
- **Copyright.** The papers are AI-written in the NCE style. They copy the format, not MES questions, and are labelled as unofficial.

## 10. Left to the builder
- Exact JSON schema and prompt wording, where split points fall for long requests, debounce timing, layout details within the existing design system, and whether to write the paper in sections. Each choice must stay inside the constraints above.
