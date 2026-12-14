# myKPT for Teachers: plan of work

Written 13 December 2026. Status: **plan for approval, no code yet.**

## Decisions already made (by the owner)

| Topic | Decision |
|---|---|
| Relationship to myKPT | **Separate app** sharing myKPT's backend (Supabase, curriculum, syllabus base, auth). |
| Owner | The Ministry will own the app. |
| Student data | Teachers see and act on their own students' activity. |
| Privacy | Teachers see progress, scores, mastery, mock results and time studied. Never a student's private tutor chats. Class-level patterns from chats only when anonymised. |
| Linking | Class codes first. Roster import later. |
| Teacher verification | Ministry staff approve every teacher account (`ministry_admin`). |
| Ministry dashboard | From the start. |
| First subject | Mathematics (Grades 7–13). Other subjects later. |
| Lesson plan format | No official template yet. Use the format in §5, and replace it if the Ministry supplies one. |

## 1. Principle: AI that helps learning, not AI for show

An AI feature is only built if it does at least one of these:

1. **Changes a teaching decision**, e.g. what to reteach tomorrow and to whom.
2. **Saves real teacher time on a task they already do**, e.g. planning, marking or writing worksheets.
3. **Gives students better practice**, i.e. targeted, checked and at the right level.

Every AI output must also be:
- **Grounded** in the Mauritian syllabus (existing syllabus knowledge base) and, where relevant, the class's real data.
- **Checked**: maths answers are verified by an independent solution, reusing the mock-exam checker.
- **Approved by the teacher** before any student sees it.
- **Measured**: we track whether it saved time or raised mastery, and drop features that don't.

## 2. Architecture: a separate app on the same backend

- **New Next.js app in `teacher/`**, next to `site/`, in **its own git repository** (and its own GitHub repo). `site/` (the student app) is not moved or changed in structure.
  - Teacher area: desktop first, works on phone.
  - `/admin` area inside the teacher app: school admins and Ministry staff.
- **Own Vercel project**, deploying from the `teacher/` folder, on its own address (e.g. a `teach.` subdomain now, a Ministry domain later). Teacher releases never redeploy the student app, and student releases never redeploy the teacher app.
- **One Supabase database.** All migrations stay in `site/supabase/migrations`, the single source of truth, so the two apps cannot drift. Both apps use the same generated types. Row-level security (RLS) stays the security boundary.
- **One sign-in system.** A teacher account is a normal account with the `teacher` role. Students who open the teacher app are turned away, and the teacher app's routing only allows approved teachers and admins.
- **Shared code:** at first, copy the few modules needed (Supabase clients, design tokens and UI primitives, maths display, the marking and question-checking engine). Once they settle, move them into a shared folder used by both apps.
- **Same stack and rules** as `site/` (Next.js 16, Tailwind v4 + shadcn/Base UI, next-intl, server-only AI calls, RLS on every table), so the same skills and checks apply.
- Roles: `student`, `teacher` (already in the schema), plus new `school_admin` and `ministry_admin`.
- UI in English, French and Kreol (existing i18n).

**New tables (outline):**
| Table | Purpose |
|---|---|
| `schools` | Official school list, with zone and type |
| `teacher_applications` | Sign-up request, approval status, who approved and when |
| `classes` | Teacher, school, subject, grade, join code, academic year |
| `class_members` | Student ↔ class, join date, status |
| `teacher_resources` | Saved lesson plans, notes, worksheets, quizzes (versioned, shareable within school) |
| `assignments`, `assignment_items`, `assignment_results` | Work set by teachers and the results that come back |
| `class_insights` | Cached AI summaries per class (anonymised, minimum group size) |
| `audit_log` | Who viewed or changed what (needed for a Ministry-owned system) |

**Access rules:**
- A teacher can read progress tables only for students in their own active classes.
- A teacher can never read `chats` or `chat_messages`.
- Ministry and school dashboards show aggregates only, with no student names. Any group smaller than a minimum size (proposed: 5) is hidden.

## 3. Phases

Each phase ends with a working release that real teachers can use.

### Phase 0: Foundations (no AI cost)
- **App setup:** create the `teacher/` Next.js app, copy the shared modules, connect it to the same Supabase project, set up lint, type check, build and Playwright tests, and create the second Vercel project and its address.
- Teacher sign-up (for now: full name, school, subjects taught, optional staff number, optional note to the reviewer; fields easy to change once the Ministry says what it needs), then the **Ministry approval queue** (approve / reject with reason / ask for more information), then an approved teacher account. The teacher sees the status of their request (pending / needs information / approved / rejected with reason) when they sign in. Phase 0 sends no email: there is no email service yet, so email notices come later once a provider is chosen. Every decision is recorded in the audit log.
- **First Ministry admins:** created by hand by the owner with a server-side script (sets the `ministry_admin` role on named accounts). There is no sign-up path to Ministry roles, and roles can never be changed from the browser.
- School list (placeholder test schools until the Ministry's official list arrives), roles, teacher and `/admin` shells in 3 languages.
- Classes with join codes. A student joins from myKPT by entering the code (the student app gets a "My classes" section).
- Teacher read policies (RLS) and the audit log.
- **Ministry dashboard v1:** number of schools, teachers and students; active users per week; approvals pending.

### Phase 1: See the class (no AI cost)
Everything here comes from data myKPT already records: lesson progress, topic mastery, starting checks, quizzes, exam practice, mock exams and study time.
- **Class dashboard:** who is active, who is behind, and mastery by unit as a heatmap of students × units.
- **Student page:** progress, starting-check result, mock exam grade, weak units.
- **"Needs attention" list** using simple, transparent rules (e.g. inactive 7+ days, or below 40% on a unit).
- **Ministry dashboard v2:** mastery by unit across schools and zones, plus usage trends (aggregated only).

### Phase 2: Teacher content tools for Maths (AI)
- **Lesson plan generator** (format in §5), linked to the syllabus unit. When a class is chosen, it adapts to that class's real weak points.
- **Lesson notes:** a teacher version (explanations, step-by-step worked examples, common errors, board plan, answers) and a student handout version.
- **Practice / worksheet builder:** three levels (support, core, stretch), with answers and mark scheme, and every answer checked by an independent solution.
- **Quick checks:** hinge questions, exit tickets, starter (retrieval) quizzes.
- **Exam-style questions** in NCE / SC / HSC style, with mark schemes (reusing the mock-exam engine).
- **"Explain it another way":** 3 alternative explanations of a concept (concrete example, visual, real Mauritian context), in en / fr / mfe.
- **Scheme of work:** a term plan built from the syllabus units and the school calendar the teacher enters.
- **Library:** save, edit, version, print/export to PDF and Word, share within the school.
- **Quality badge:** resources reviewed by a Maths specialist get a "Reviewed" mark and can be shared nationally.

### Phase 3: Close the loop (AI light)
- **Assign** lessons, practice sets, quizzes or a mock exam to a class, a group or one student, with a due date.
- Students see assignments in myKPT. Work is marked automatically (marking already exists) and results flow back to the teacher.
- **"Did it work?":** mastery on the targeted unit before vs after the assignment.

### Phase 4: Insight that drives tomorrow's lesson (AI)
- **Morning briefing per class:** 3 things to reteach, who needs help, and a ready 10-minute starter. One tap turns it into an assignment.
- **Misconception detection:** groups wrong answers by cause (e.g. "compares decimals by number of digits"). Uses answers, plus anonymised class-level patterns from tutor chats only above the minimum group size.
- **Suggested groups:** e.g. "These 6 students need ratio again; these 4 are ready for stretch work."
- **One-tap fix:** insight, then a generated targeted practice set, then teacher approval, then assignment, then the result.

### Phase 5: Marking and families (AI)
- **Photo marking of handwritten scripts:** the teacher uploads photos, gets suggested marks with method marks and feedback, and can override each mark (reusing mock-exam marking).
- **Report comment drafts** from real data, which the teacher edits.
- **Parent updates** through the existing parent link, teacher-approved, with progress only.

### Phase 6: Scale
- Other subjects, one at a time, each with its own quality check.
- Ministry roster import, replacing class codes where available.
- Native-speaker review of Kreol and French, and offline packs for teachers.

## 4. Quality gates for every AI tool

1. Grounded in syllabus extracts. If the syllabus base has nothing, the tool says so.
2. Maths: every answer is independently re-solved. Any mismatch means regenerate, or flag to the teacher.
3. Before release: a test set of 30 lesson plans/worksheets rated by real Maths teachers. Ship only if they rate it as usable with light edits.
4. A "Report a problem" button on every output. Reports are reviewed weekly.
5. Nothing reaches students without teacher approval.

## 5. Lesson plan format (proposed, until the Ministry supplies one)

1. **Header:** subject, grade, unit and lesson (from the syllabus), duration, class.
2. **Learning objectives**, taken from the syllabus.
3. **Success criteria:** "Students can…" statements.
4. **Prior knowledge and likely misconceptions.** When a class is linked, these come from its real data.
5. **Resources and materials.**
6. **Lesson sequence, with timings:**
   - Starter / retrieval quiz
   - Teacher explanation with worked examples
   - Guided practice
   - Independent practice at three levels (support / core / stretch)
   - Check for understanding (hinge question)
   - Plenary / exit ticket
7. **Differentiation and inclusion notes**, e.g. learning needs and language support (en/fr/mfe).
8. **Homework:** can be assigned in myKPT with one tap.
9. **Assessment:** how learning will be checked.
10. **Teacher reflection:** filled in after the lesson. It feeds the next plan.

## 6. How success is measured

- Teacher time saved per week (self-reported plus time spent in the tools)
- Weekly active teachers and classes
- Assignment completion rate
- Mastery gain on targeted units, before vs after
- Teacher ratings and problem reports per AI output

## 7. Dependencies and risks

- **AI running costs:** Phases 2, 4 and 5 need API budget. Phases 0, 1 and the Ministry dashboard need none.
- **Data protection:** under the Data Protection Act 2017, parental consent is required for under-16s (already planned for myKPT). A data protection impact assessment is needed for a Ministry system.
- **Hosting location:** the database is currently in Mumbai and functions run in Washington. The Ministry may require a specific data location.
- **Kreol and French quality:** native review is needed before teachers rely on it.
- **Copied code drifting:** until the shared folder exists, a fix to copied code (e.g. marking) must be applied in both apps. Keep the copied set small and list it in `teacher/README`.
- **Shared database changes:** a migration made for the teacher app also affects the student app. Every migration is tested against both apps before `supabase db push`.

## 8. Open questions for the Ministry / owner (not assumed)

1. ~~Who approves teachers?~~ **Decided: the Ministry.** First Ministry admin accounts are **created by hand** by the owner at launch (no public sign-up for Ministry roles). Sign-up fields for now: full name, school, subjects, optional staff number, optional note to the reviewer. To confirm with the Ministry later: whether other details are needed.
2. Source of the official school list (names, zones, school types)? **For now: a placeholder list** of clearly fake test schools (e.g. "Test School A, Zone 1"), marked `is_placeholder`. Real school names are not guessed. When the Ministry supplies the official list, it replaces the placeholders and any test accounts are moved or removed.
3. Which figures must the Ministry dashboard show (e.g. by zone, school type, gender)?
4. Standard lesson length (period duration) per school level?
5. Can the Ministry or MIE provide Maths specialists to review AI resources for the "Reviewed" badge?
6. Are there data location or security requirements (hosting country, pen test)?
7. Should teacher resources be shareable nationally, or only within a school, at first?
