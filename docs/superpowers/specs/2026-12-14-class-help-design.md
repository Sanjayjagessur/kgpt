# Who needs help: class view and assigned practice

Status: design, for owner approval. Date: 2026-12-14.
Apps: teacher app (`teacher/`, separate repo) and student app (`site/`), sharing one Supabase database.

## Why

The teacher app today shows a class roster and parent status, but nothing about learning. Every serious competitor gives teachers a view of student work (all 13 instruction-focused AI tools in a 2026 review did), and the big ones (Khanmigo, MagicSchool) flag safety issues but not a student who is stuck on the work. myKPT already records every starting check and quiz answer, so it can tell a teacher, in a minute, who is falling behind and on what, and let them act on it. This is the first of three post-demo teacher features (the others, set-work with AI marking and a head-teacher/impact view, are out of scope here) and the base the other two build on. It also strengthens the investor and Ministry story.

## Who and the moment

A teacher opens a class before a lesson. In the first minute they want to know which students are falling behind and need help, see exactly which questions those students got wrong, and give them practice.

## What "falling behind" means (owner decision)

Getting a topic wrong in **starting checks and quizzes**. A topic is one unit of the syllabus. Logging in rarely is **not** part of it.

Exact rule (my calls, accepted by the owner in the playback):
- Only units of the class's own subject and grade count.
- For each student and unit, take the student's **latest completed attempt** on that unit, starting check or quiz, whichever finished last, within the **last 30 days**.
- The student is struggling on that unit when that attempt scored **below 50%**. Starting check score = right answers / questions (a "don't know" counts as wrong); quiz score = the stored score.
- A student leaves a topic as soon as a later attempt on the unit, including teacher-assigned practice, scores 50% or more, or once the struggling attempt is older than 30 days.

## The class page (owner chose layout B: grouped by topic)

A new section at the top of the class page, "Topics where students struggle":
- One card per struggling unit, the unit with the most struggling students first (ties: lowest average score first).
- Each card: unit title, number of students, their names, and the question most of them got wrong (shown as the question text, in the language it was asked).
- Each card has an "Assign practice to all N" button (just "Assign practice" for one student).
- Each student name opens their answers (below).
- When no one is struggling: a calm line saying everyone is on track (or, when the class has no results yet, that results appear once students take checks and quizzes).
- Ended classes show no struggling section at all (my call, consistent with the owner's parent-reports decision: a teacher of an ended class no longer reads students' results; `teacher_has_student` already requires an active class).

"Most missed question" (my call): new quiz and starting-check attempts store, for each question, its bank position and the locale it was asked in. The same question across students means the same unit, source (check or quiz), locale and bank position. Older attempts without positions are matched by exact question text within the same source. The card shows the question missed by the most struggling students; ties go to the more recent.

## A student's answers

Clicking a student on a topic shows the struggling attempt: kind (starting check or quiz), date, score, then every question with the student's answer and the right answer, wrong ones marked. Questions appear in the language the student took them in. Tutor chats are never shown (unchanged rule). This view also has an "Assign practice" button for that one student.

## Assigned practice (owner confirmed)

- "Assign practice" creates one assignment per chosen student for that unit.
- On the student's Today page, an assigned practice item appears **at the top**, above the existing plan items: "Your teacher set you practice: <unit>". It opens a quiz on that unit.
- The quiz is the existing unit quiz (6 questions drawn from the unit's quiz bank, in the student's own language, `startQuiz`), linked to the assignment. My call: reuse the bank rather than generate new questions per student; "questions like the ones they missed" is met by drawing from the same unit. Weighting towards missed skills is left for later.
- When the student finishes it, the assignment is marked done with its score. It also counts as their latest attempt, so a score of 50% or more takes them off the struggling list.
- The teacher sees, on the topic card and in the student's view, who has practice pending and who did it, with the score.
- Assignments belong to a class. Assigning again in the same class to a student who already has pending practice on that unit does not duplicate it. Each teacher sees only their own class's assignments (my call).
- Completion (my call): any quiz on that unit the student completes after the assignment was made completes it, including one started from Revision; the assignment records that attempt and its score.
- The student's Today page shows at most one practice item per unit, even when two classes set the same unit, and only for assignments from classes the student is still in and that are not ended (my call).
- An assignment left undone for 14 days stops showing on the Today page (my call; it stays visible to the teacher as not done).

## Constraints

- Teacher app never uses the Supabase service role at runtime. All teacher reads and the assign action go through security definer functions (`search_path ''`) that check the caller teaches the class and the class is not ended (same pattern as `class_student_report` and `teacher_has_student`).
- Teachers only see students in their own active classes, and only units of the class's subject and grade.
- Students never receive correct answers before submitting. Starting checks already hold to this (no student policies on `check_attempts`). Quizzes currently do not: `quiz_attempts` has a student "own rows read" policy and stores `correctOption` when a quiz starts. The owner chose not to close that now (see below).
- All UI text through next-intl in en, fr and mfe (Kreol needs native review).
- Mobile first at 360 px; axe checks pass; no sideways page scroll.
- No fake data. Demo and test data are throwaway accounts, deleted after.
- Owner approves each `supabase db push` and each `git push` (main deploys production).

## Not in this feature

Marking written answers, past-paper practice, head-teacher and Ministry views, alerts by email or WhatsApp, login-frequency signals, generating new questions per student.

## Quiz-answer gap (owner decision: not now)

The owner decided on 2026-12-14 not to close the quiz-answer gap in this feature. The `quiz_attempts` student read policy stays, so a technically able student could read answers before submitting and fake a practice score. Teachers should treat practice scores as indicative. Closing it later means dropping that policy and moving the Today plan, quiz history and revision reads to server code, in one migration.

## Left to the builder

Table and function names, exact layout and copy within the above, how the Today item is styled, and how the student's answers view opens (separate page or panel).
