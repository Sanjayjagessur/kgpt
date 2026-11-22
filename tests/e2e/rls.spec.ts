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
  // Stable seeded unit id. The "mfe" check is used because no English test reads it.
  const unitId = "7899c924-4998-5184-bbda-1a63f3c18c3b";
  let insertedCheck = false;
  try {
    const { data: existing } = await admin
      .from("unit_checks")
      .select("unit_id")
      .eq("unit_id", unitId)
      .eq("locale", "mfe")
      .maybeSingle();
    if (!existing) {
      const { error } = await admin
        .from("unit_checks")
        .insert({ unit_id: unitId, locale: "mfe", content: { questions: [] }, model: "rls-test" });
      expect(error).toBeNull();
      insertedCheck = true;
    }
    await passStartingCheck(a!.id, unitId);

    // The rows exist (service role sees them) ...
    const { data: adminChecks } = await admin.from("unit_checks").select("unit_id").eq("unit_id", unitId).eq("locale", "mfe");
    expect(adminChecks).toHaveLength(1);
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
    if (insertedCheck) await admin.from("unit_checks").delete().eq("unit_id", unitId).eq("locale", "mfe");
    await deleteTestStudent(a!.id);
  }
});
