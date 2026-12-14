# Parent reports: design

Date: 2026-12-14. Owner approved the description in chat on 2026-12-14.
This replaces the "Parents" part (stage 4) of `2026-11-22-starting-check-learning-plan-design.md`.
Deadline: ready on 2026-12-15 for the Ministry demo on 2026-12-16.

## Why

Parents have no view of their child's learning today. The owner wants home and school linked through myKPT, under the same privacy rules the Ministry has already seen: parents and teachers see progress, never the private tutor chats. It must be visible in the demo: the student sharing a link, the teacher sending a report, the parent page opening on a phone, and a count on the Ministry dashboard.

## Goals

1. Every student has one private parent link to a read-only web page about their own learning.
2. The student can send it on WhatsApp from the Progress page, and see, re-send or replace it in Settings.
3. A teacher can send each student's weekly summary and parent link on WhatsApp from the class page, and sees whether each parent has opened the link.
4. The Ministry dashboard shows how many parents are connected, as a number only.

## Non-goals (for now)

- Automatic weekly WhatsApp messages sent by myKPT. These need a Meta-approved WhatsApp Business account; they come after the demo.
- Email or SMS. There is no email or SMS provider.
- Parent accounts, sign-in, or parents replying.
- A full teacher progress view (Phase 1 of the teacher plan). Teachers only get the same weekly summary the parent sees, as the content of the report.

## Anti-goals (failure even if it works)

- A parent or teacher ever sees the tutor chats, notes or anything the student wrote.
- myKPT stores parents' phone numbers. (The parent's name is kept only as the consent record, as the existing permission step already does.)
- Anyone sees the report without a parent or guardian having confirmed who they are.
- The parent page reveals anything about other students, the school, or the class.
- Someone can find a child's page without the link (guessable links, search engines, the link leaking through referrer headers or logs).
- The teacher app gets a service-role key, or any teacher can read a student outside their own classes.
- The parent page and the teacher report show different numbers for the same student.
- Slowing down the student app.

## Decisions taken by the owner

- Link from the student app; sending reports from the teacher app; a count on the Ministry dashboard.
- Every student automatically has a link. The student cannot turn it off (decided 2026-11), but can replace it; the old link then stops working at once.
- **The parent confirms once (owner, 2026-12-14).** The first time the link is opened, the page asks the person to confirm "I am <first name>'s parent or guardian" and type their name. That is saved as a consent record in `parent_consents`. Only then is the report shown. Later visits from that browser go straight to the report; a visit from a new browser asks again and adds another consent record.
- A parent counts as **connected** once they have confirmed. This is what the teacher's column and the Ministry count use, so a WhatsApp link preview never counts.
- WhatsApp now = a button that opens WhatsApp with the message already written (`https://wa.me/?text=…`); the sender picks the contact and presses send.
- Parent page content: this week's study time and streak, units mastered, starting-check results, and topics the child finds hard. Never chats, and it says so.
- Languages: English, French, Kreol Morisien.
- Teacher app: a "Send report on WhatsApp" button per student on the class page, and a "Parents" column showing whether the parent has opened the link at least once.
- Ministry: number of parents connected; groups of 1 to 4 are hidden like everything else.

## How it works

### One summary, computed in one place

A single database function builds the report for one student (`private.parent_report(student_id)`), returning JSON. Two public, `security definer` functions call it and are the only ways in:

- `public.parent_link_state(p_token text)` and `public.confirm_parent(p_token text, p_parent_name text)` for the parent page, callable without signing in. The first says whether the link is valid and gives the child's first name for the confirmation step; the second saves the consent record.
- `public.parent_report_by_token(p_token text, p_consent_id uuid)` for the parent page. It looks the link up by the SHA-256 hash of the token and answers only when the consent record belongs to that link; otherwise null. The consent id is kept in a cookie for that link (http-only, the parent page's path only).
- `public.class_student_report(p_class_id uuid, p_student_id uuid)` for the teacher. It only answers when the caller is the class's teacher and the student is a current member of that class. It also returns the parent link, so the teacher can send it.

The teacher app calls only the second function, with the teacher's own session. No service role is involved.

### Report contents (all times in Mauritius time)

- The student's display name (first name or nickname) and grade.
- Study time in the last 7 days, and the current streak in days (from `study_days`).
- Units mastered, out of the units in their grade and subjects (from `topic_mastery`).
- Starting checks completed in the last 30 days: unit title and "already knew N of M lessons" (from `check_attempts.result`).
- Up to 3 topics to work on: the units with the lowest mastery score that the student has started (from `topic_mastery`), with the subject.
- The date the report was made.

It contains nothing else: no chats, notes, flashcard text, answers, class, school or teacher name.

### The link

- A table `parent_links`: one row per link, holding the token itself (so the student and teacher can re-send it), its hash for lookup, when it was created, and when it was replaced. `parent_consents` gains a nullable `parent_link_id`.
- The token is 32 random bytes (43 URL-safe characters). The link is `<student site>/parent/<token>`.
- RLS is on with no policies. Students reach their own link through `my_parent_link()`, which creates it on first use, and `replace_parent_link()`. Both are `security definer` and work for students only.
- Replacing a link creates a new token; the old one stops working at once, and the parent must confirm again on the new link.
- The link is `<student site>/family/<token>`. (`/parent/<token>` is already the parent permission and payment page, and stays as it is.)

### Student app

- **Progress page:** a "My parent's view" card. It says what parents see (and that chats stay private), and has a "Send to my parent on WhatsApp" button. The message is short, in the student's language, with the link.
- **Settings:** a "Parent link" section: the link, a copy button, the WhatsApp button, who has confirmed (name and date), and "Replace link", with a confirmation that the old link will stop working.
- **Parent page** `/family/<token>`: first the one-time confirmation step, then the report. Public, phone-first, read-only, no app menu. It has a language switcher (English, French, Kreol), says that chats stay private, and links to the privacy notice. An unknown or replaced link shows a plain "This link doesn't work any more" page. Responses are `noindex`, `no-store`, and `Referrer-Policy: no-referrer`.

### Teacher app

On the class page, each student row gets:
- a "Parent" status: "Connected" (a parent has confirmed on the current link) or "Not connected yet";
- a "Send report on WhatsApp" button, which opens WhatsApp with that student's weekly summary (a few lines) and the parent link.

The student site's address comes from an environment variable in the teacher app, so the link is always right.

### Ministry dashboard

`ministry_insights` gains `parentsConnected`: students with at least one parent confirmed on their current link, with 1 to 4 shown as "Not shown". With few real parents before the demo the tile will say "Not shown"; never fill it with test accounts. It appears as a tile next to "Active students".

### Privacy notice

The privacy page gains a "Your parents" section: every student has a private parent link showing their progress (never chats); a teacher can send it to a parent; the student can replace it at any time.

## Constraints

- Migrations live only in `site/supabase/migrations`; the owner approves every `db push`.
- The teacher app never holds a service-role key.
- All new text in en, fr and mfe; the Kreol text needs native review.
- Phone-first: usable at 360 px, no WCAG A/AA violations (axe), and keyboard friendly.
- Tests first; tests run against the live shared database with test accounts that clean up after themselves.

## Left to the builder

- Exact wording and layout, within the existing design system.
- (Builder's call, recorded) The student sees the confirmed parent's name; the teacher sees only "Connected"; the Ministry sees only the count.
- How "topics to work on" breaks ties.
- The exact WhatsApp message text, as long as it is short and holds no chat content.
