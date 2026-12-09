import { fixturePaper } from "./helpers/mock-paper";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { adminClient, createTestStudent, deleteTestStudent, passStartingCheck } from "./helpers/supabase";

// Database-level checks; one browser project is enough.
test.skip(({ isMobile }) => isMobile || !adminClient(), "runs once, needs Supabase keys");

test("students cannot read or change each other's data", async () => {
  const a = await createTestStudent("rls-a");
  const b = await createTestStudent("rls-b");
  try {
    const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false },
    });
    const { error: signInError } = await client.auth.signInWithPassword({ email: a!.email, password: a!.password });
    expect(signInError).toBeNull();

    const { data: profiles } = await client.from("profiles").select("id");
    expect(profiles?.map((p) => p.id)).toEqual([a!.id]);

    // Writing into another student's rows is rejected.
    const { error: insertError } = await client
      .from("student_subjects")
      .insert({ user_id: b!.id, subject_id: "mathematics" });
    expect(insertError).not.toBeNull();

    // Students cannot promote themselves to teacher.
    const { error: roleError } = await client.from("profiles").update({ role: "teacher" }).eq("id", a!.id);
    expect(roleError).not.toBeNull();

    // Students cannot forge assistant messages or study time rows directly.
    const { data: chat } = await client.from("chats").insert({ user_id: a!.id }).select("id").single();
    const { error: forgeError } = await client
      .from("chat_messages")
      .insert({ chat_id: chat!.id, user_id: a!.id, role: "assistant", content: "fake" });
    expect(forgeError).not.toBeNull();
    const { error: studyError } = await client
      .from("study_days")
      .insert({ user_id: a!.id, day: "2026-01-01", seconds: 86400 });
    expect(studyError).not.toBeNull();

    // Lesson progress feeds mastery, so students cannot write it directly.
    const { data: someLesson } = await client.from("lessons").select("id").limit(1).single();
    const { error: progressError } = await client
      .from("lesson_progress")
      .insert({ user_id: a!.id, lesson_id: someLesson!.id, status: "completed", best_score: 100 });
    expect(progressError).not.toBeNull();
    const { error: masteryError } = await client
      .from("topic_mastery")
      .insert({ user_id: a!.id, unit_id: "7899c924-4998-5184-bbda-1a63f3c18c3b", level: "mastered", score: 100 });
    expect(masteryError).not.toBeNull();

    // Quiz scores, exam marks and shared revision material are written by the server only.
    const unitId = "7899c924-4998-5184-bbda-1a63f3c18c3b";
    const { error: quizError } = await client
      .from("quiz_attempts")
      .insert({ user_id: a!.id, unit_id: unitId, questions: [], score: 100, completed_at: new Date().toISOString() });
    expect(quizError).not.toBeNull();
    const { data: question } = await client.from("exam_questions").select("id").limit(1).single();
    const { error: examError } = await client
      .from("exam_attempts")
      .insert({ user_id: a!.id, question_id: question!.id, answer: "x", awarded_marks: 20, feedback: {} });
    expect(examError).not.toBeNull();
    const { error: contentError } = await client
      .from("unit_revision_content")
      .upsert({ unit_id: unitId, locale: "en", kind: "quiz", content: {}, model: "fake" });
    expect(contentError).not.toBeNull();

    // Flashcards are the student's own; another student's cards are out of reach.
    const { error: cardError } = await client
      .from("flashcards")
      .insert({ user_id: a!.id, unit_id: unitId, front: "Q", back: "A" });
    expect(cardError).toBeNull();
    const { error: otherCardError } = await client
      .from("flashcards")
      .insert({ user_id: b!.id, unit_id: unitId, front: "Q", back: "A" });
    expect(otherCardError).not.toBeNull();

    // Signed-out visitors see no curriculum or profiles.
    const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false },
    });
    const { data: anonSubjects } = await anon.from("subjects").select("id");
    expect(anonSubjects ?? []).toEqual([]);
  } finally {
    await deleteTestStudent(a!.id);
    await deleteTestStudent(b!.id);
  }
});

test("starting check tables are not readable by students", async () => {
  const a = await createTestStudent("rls-check");
  const admin = adminClient()!;
  // Grade 10 Mathematics Unit 1. unit_checks is a shared cache the app reads, so this test only reads it.
  const unitId = "7899c924-4998-5184-bbda-1a63f3c18c3b";
  try {
    // The rows exist (service role sees them) ...
    const { data: adminChecks } = await admin.from("unit_checks").select("unit_id").eq("unit_id", unitId).eq("locale", "en");
    expect(adminChecks, "the generation test must run first (starting-check.spec.ts)").toHaveLength(1);
    await passStartingCheck(a!.id, unitId);
    const { data: adminAttempts } = await admin.from("check_attempts").select("id").eq("user_id", a!.id);
    expect(adminAttempts).toHaveLength(1);

    const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false },
    });
    const { error: signInError } = await client.auth.signInWithPassword({ email: a!.email, password: a!.password });
    expect(signInError).toBeNull();

    // ... but both tables hold correct answers, so even a student's own rows stay server-side.
    const { data: checks } = await client.from("unit_checks").select("unit_id");
    expect(checks ?? []).toEqual([]);
    const { data: attempts } = await client.from("check_attempts").select("id");
    expect(attempts ?? []).toEqual([]);
    const { error: forgeError } = await client
      .from("check_attempts")
      .insert({ user_id: a!.id, unit_id: unitId, locale: "en", questions: [] });
    expect(forgeError).not.toBeNull();
  } finally {
    await deleteTestStudent(a!.id);
  }
});

test("mock exam tables: papers unreadable, attempts own-only", async () => {
  const a = await createTestStudent("rls-mock-a");
  const b = await createTestStudent("rls-mock-b");
  const admin = adminClient()!;
  const signedIn = async (s: { email: string; password: string }) => {
    const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false },
    });
    const { error } = await client.auth.signInWithPassword(s);
    expect(error).toBeNull();
    return client;
  };
  let paperId: string | null = null;
  try {
    const { data: paper, error: paperError } = await admin
      .from("mock_papers")
      .insert({ subject_id: "mathematics", grade: 9, content: fixturePaper(), model: "test" })
      .select("id")
      .single();
    expect(paperError).toBeNull();
    paperId = paper!.id;
    const { data: attempt, error: attemptError } = await admin
      .from("mock_attempts")
      .insert({ user_id: a!.id, paper_id: paperId, mode: "screen", status: "marked", total: 40, grade: 6 })
      .select("id")
      .single();
    expect(attemptError).toBeNull();

    const ca = await signedIn(a!);
    // The paper holds the mark scheme: never readable by students.
    const { data: papers } = await ca.from("mock_papers").select("id");
    expect(papers ?? []).toEqual([]);
    // Own attempt is readable ...
    const { data: own } = await ca.from("mock_attempts").select("id, total");
    expect(own).toEqual([{ id: attempt!.id, total: 40 }]);
    // ... but not writable.
    await ca.from("mock_attempts").update({ total: 100 }).eq("id", attempt!.id);
    const { data: after } = await admin.from("mock_attempts").select("total").eq("id", attempt!.id).single();
    expect(after!.total).toBe(40);
    const { error: forgeError } = await ca.from("mock_attempts").insert({ user_id: a!.id, mode: "screen" });
    expect(forgeError).not.toBeNull();

    // Another student sees nothing.
    const cb = await signedIn(b!);
    const { data: others } = await cb.from("mock_attempts").select("id");
    expect(others ?? []).toEqual([]);
  } finally {
    if (paperId) await admin.from("mock_papers").delete().eq("id", paperId);
    await deleteTestStudent(a!.id);
    await deleteTestStudent(b!.id);
  }
});
