import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { adminClient, createTestUser, deleteTestStudent, signedInClient, type TestRole } from "./helpers/supabase";

// Database-level checks for "who needs help": class results, practice assignments.
test.skip(({ isMobile }) => isMobile || !adminClient(), "runs once, needs Supabase keys");
test.describe.configure({ mode: "serial", timeout: 600_000 });

type User = { id: string; email: string; password: string; client: SupabaseClient };

const created: string[] = [];
test.afterAll(async () => {
  await Promise.all(created.map((id) => deleteTestStudent(id)));
});

const admin = () => adminClient()!;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

async function user(tag: string, role: TestRole = "student", displayName = "Aisha"): Promise<User> {
  const u = (await createTestUser(`ch-${tag}`, role))!;
  created.push(u.id);
  await admin().from("profiles").update({ display_name: displayName, grade: 9 }).eq("id", u.id);
  return { ...u, client: await signedInClient(u.email, u.password) };
}

async function teacher(tag: string): Promise<User> {
  const t = await user(`${tag}-t`, "teacher", "Teacher");
  const { data: school } = await admin().from("schools").select("id").limit(1).single();
  expect(
    (
      await admin()
        .from("teacher_applications")
        .insert({
          user_id: t.id,
          full_name: "Test Teacher",
          school_id: school!.id,
          subjects: ["mathematics"],
          status: "approved",
        })
    ).error,
  ).toBeNull();
  await admin().from("profiles").update({ school_id: school!.id }).eq("id", t.id);
  return t;
}

async function classWith(t: User, students: User[]): Promise<string> {
  const { data, error } = await t.client.rpc("create_class", {
    p_name: "Grade 9 Help",
    p_subject_id: "mathematics",
    p_grade: 9,
    p_academic_year: 2026,
  });
  expect(error).toBeNull();
  const row = (data as { id: string; join_code: string }[])[0];
  for (const s of students) expect((await s.client.rpc("join_class", { p_code: row.join_code })).error).toBeNull();
  return row.id;
}

async function unitIds(subject: string, n: number): Promise<string[]> {
  const { data } = await admin()
    .from("units")
    .select("id")
    .eq("subject_id", subject)
    .eq("grade", 9)
    .order("position")
    .limit(n);
  return (data ?? []).map((u) => u.id);
}

/** Four questions; the first `right` answers are correct. */
function questionsAndAnswers(right: number) {
  const questions = [0, 1, 2, 3].map((i) => ({
    question: `Q${i}`,
    options: ["a", "b", "c", "d"],
    correctOption: 1,
    explanation: "why",
    bankIndex: i,
  }));
  const answers = questions.map((_, i) => (i < right ? 1 : 0));
  return { questions, answers };
}

async function seedCheck(studentId: string, unitId: string, right: number, completedAt: string) {
  const { questions, answers } = questionsAndAnswers(right);
  const { error } = await admin()
    .from("check_attempts")
    .insert({
      user_id: studentId,
      unit_id: unitId,
      locale: "en",
      questions: questions.map((q) => ({ ...q, lessonPositions: [1], prerequisite: "" })),
      answers,
      result: { lessons: [], prerequisites: [] },
      created_at: completedAt,
      completed_at: completedAt,
    });
  expect(error).toBeNull();
}

async function seedQuiz(studentId: string, unitId: string, score: number, completedAt: string | null) {
  const { questions, answers } = questionsAndAnswers(Math.round((score / 100) * 4));
  const { data, error } = await admin()
    .from("quiz_attempts")
    .insert({
      user_id: studentId,
      unit_id: unitId,
      questions,
      answers: completedAt ? answers : [],
      score: completedAt ? score : null,
      created_at: completedAt ?? new Date().toISOString(),
      completed_at: completedAt,
      locale: "en",
    })
    .select("id")
    .single();
  expect(error).toBeNull();
  return data!.id as number;
}

type Recent = {
  student_id: string;
  unit_id: string;
  source: string;
  score: number | null;
  questions: { explanation?: string }[];
};

test("class_recent_attempts returns the latest attempt per student and unit", async () => {
  const t = await teacher("recent");
  const s = await user("recent-s");
  const classId = await classWith(t, [s]);
  const [u1, u2] = await unitIds("mathematics", 2);
  const [physics] = await unitIds("physics", 1);

  await seedCheck(s.id, u1, 1, daysAgo(3)); // 25%, older
  await seedQuiz(s.id, u1, 75, daysAgo(1)); // latest on u1
  await seedQuiz(s.id, u2, 25, daysAgo(31)); // too old
  if (physics) await seedQuiz(s.id, physics, 25, daysAgo(1)); // other subject

  const { data, error } = await t.client.rpc("class_recent_attempts", { p_class_id: classId });
  expect(error).toBeNull();
  const rows = data as Recent[];
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ student_id: s.id, unit_id: u1, source: "quiz", score: 75 });
  expect(rows[0].questions[0].explanation).toBeUndefined();
});

test("only the class's active teacher can read results", async () => {
  const t = await teacher("access");
  const other = await teacher("access-o");
  const s = await user("access-s");
  const classId = await classWith(t, [s]);

  for (const c of [other.client, s.client]) {
    const { error } = await c.rpc("class_recent_attempts", { p_class_id: classId });
    expect(error?.message).toContain("not_allowed");
    expect((await c.rpc("class_practice", { p_class_id: classId })).error?.message).toContain("not_allowed");
  }
  await admin().from("classes").update({ archived_at: new Date().toISOString() }).eq("id", classId);
  expect((await t.client.rpc("class_recent_attempts", { p_class_id: classId })).error?.message).toContain(
    "not_allowed",
  );
  expect((await t.client.rpc("class_practice", { p_class_id: classId })).error?.message).toContain("not_allowed");
});

test("assign_practice creates once per student and skips non-members", async () => {
  const t = await teacher("assign");
  const s = await user("assign-s");
  const outsider = await user("assign-x");
  const classId = await classWith(t, [s]);
  const [u1] = await unitIds("mathematics", 1);
  const [physics] = await unitIds("physics", 1);

  const first = await t.client.rpc("assign_practice", {
    p_class_id: classId,
    p_unit_id: u1,
    p_student_ids: [s.id, outsider.id],
  });
  expect(first.error).toBeNull();
  expect(first.data).toBe(1);
  const again = await t.client.rpc("assign_practice", { p_class_id: classId, p_unit_id: u1, p_student_ids: [s.id] });
  expect(again.data).toBe(0);

  const { data: practice } = await t.client.rpc("class_practice", { p_class_id: classId });
  expect(practice).toHaveLength(1);

  const wrong = await t.client.rpc("assign_practice", {
    p_class_id: classId,
    p_unit_id: physics,
    p_student_ids: [s.id],
  });
  expect(wrong.error?.message).toContain("invalid_unit");
});

test("finishing a quiz on the unit completes practice from every class", async () => {
  const t1 = await teacher("done-1");
  const t2 = await teacher("done-2");
  const s = await user("done-s");
  const c1 = await classWith(t1, [s]);
  const c2 = await classWith(t2, [s]);
  const [u1] = await unitIds("mathematics", 1);

  // A quiz finished before the practice was set does not count.
  await seedQuiz(s.id, u1, 100, daysAgo(1));
  await t1.client.rpc("assign_practice", { p_class_id: c1, p_unit_id: u1, p_student_ids: [s.id] });
  await t2.client.rpc("assign_practice", { p_class_id: c2, p_unit_id: u1, p_student_ids: [s.id] });
  const pending = await admin().from("practice_assignments").select("completed_at").eq("student_id", s.id);
  expect(pending.data?.every((r) => r.completed_at === null)).toBe(true);

  const attemptId = await seedQuiz(s.id, u1, 0, null);
  await admin()
    .from("quiz_attempts")
    .update({ score: 70, answers: [1, 1, 1, 0], completed_at: new Date().toISOString() })
    .eq("id", attemptId);

  const { data } = await admin()
    .from("practice_assignments")
    .select("score, quiz_attempt_id, completed_at")
    .eq("student_id", s.id);
  expect(data).toHaveLength(2);
  for (const r of data!) {
    expect(Number(r.score)).toBe(70);
    expect(r.quiz_attempt_id).toBe(attemptId);
    expect(r.completed_at).not.toBeNull();
  }
});

test("my_practice shows each unit once and hides stale, ended or left classes", async () => {
  const t1 = await teacher("mine-1");
  const t2 = await teacher("mine-2");
  const s = await user("mine-s");
  const c1 = await classWith(t1, [s]);
  const c2 = await classWith(t2, [s]);
  const [u1] = await unitIds("mathematics", 1);
  await t1.client.rpc("assign_practice", { p_class_id: c1, p_unit_id: u1, p_student_ids: [s.id] });
  await t2.client.rpc("assign_practice", { p_class_id: c2, p_unit_id: u1, p_student_ids: [s.id] });

  const mine = async () => {
    const { data, error } = await s.client.rpc("my_practice");
    expect(error).toBeNull();
    return data as { unit_id: string }[];
  };
  expect(await mine()).toEqual([expect.objectContaining({ unit_id: u1 })]);

  // Class 2 ends: class 1 still shows it.
  await admin().from("classes").update({ archived_at: new Date().toISOString() }).eq("id", c2);
  expect(await mine()).toHaveLength(1);
  // Student leaves class 1: nothing left.
  expect((await s.client.rpc("leave_class", { p_class_id: c1 })).error).toBeNull();
  expect(await mine()).toHaveLength(0);

  // A stale assignment (15 days) in an active class is hidden too.
  const t3 = await teacher("mine-3");
  const c3 = await classWith(t3, [s]);
  await t3.client.rpc("assign_practice", { p_class_id: c3, p_unit_id: u1, p_student_ids: [s.id] });
  expect(await mine()).toHaveLength(1);
  await admin()
    .from("practice_assignments")
    .update({ created_at: daysAgo(15) })
    .eq("class_id", c3);
  expect(await mine()).toHaveLength(0);

  // A removed student is not in that class's results any more.
  const { data: rows } = await t3.client.rpc("class_practice", { p_class_id: c3 });
  expect(rows).toHaveLength(1);
  expect((await t3.client.rpc("remove_class_member", { p_class_id: c3, p_student_id: s.id })).error).toBeNull();
  const after = await t3.client.rpc("class_practice", { p_class_id: c3 });
  expect(after.data).toHaveLength(0);
});

test("students cannot read or write assignments directly", async () => {
  const t = await teacher("rls");
  const s = await user("rls-s");
  const classId = await classWith(t, [s]);
  const [u1] = await unitIds("mathematics", 1);
  await t.client.rpc("assign_practice", { p_class_id: classId, p_unit_id: u1, p_student_ids: [s.id] });

  const { data } = await s.client.from("practice_assignments").select("id");
  expect(data ?? []).toHaveLength(0);
  const { error } = await s.client.rpc("assign_practice", {
    p_class_id: classId,
    p_unit_id: u1,
    p_student_ids: [s.id],
  });
  expect(error?.message).toContain("not_allowed");
});

test("practice that went stale can be set again and reaches the student", async () => {
  const t = await teacher("stale");
  const s = await user("stale-s");
  const classId = await classWith(t, [s]);
  const [u1] = await unitIds("mathematics", 1);
  expect(
    (await t.client.rpc("assign_practice", { p_class_id: classId, p_unit_id: u1, p_student_ids: [s.id] })).data,
  ).toBe(1);
  await admin()
    .from("practice_assignments")
    .update({ created_at: daysAgo(15) })
    .eq("class_id", classId);
  expect(((await s.client.rpc("my_practice")).data as unknown[]).length).toBe(0);

  const again = await t.client.rpc("assign_practice", { p_class_id: classId, p_unit_id: u1, p_student_ids: [s.id] });
  expect(again.error).toBeNull();
  expect(again.data).toBe(1);
  expect(((await s.client.rpc("my_practice")).data as unknown[]).length).toBe(1);
  // Still one pending row, not two.
  const { data } = await admin().from("practice_assignments").select("id").eq("class_id", classId);
  expect(data).toHaveLength(1);
});

test("an odd stored attempt does not break the class results", async () => {
  const t = await teacher("odd");
  const s = await user("odd-s");
  const classId = await classWith(t, [s]);
  const [u1, u2] = await unitIds("mathematics", 2);
  const good = { question: "Q0", options: ["a", "b", "c", "d"], correctOption: 1, explanation: "why", bankIndex: 0 };
  expect(
    (
      await admin()
        .from("quiz_attempts")
        .insert({
          user_id: s.id,
          unit_id: u1,
          questions: [good, "oops", null],
          answers: [1, 1, 1],
          score: 33,
          completed_at: new Date().toISOString(),
        })
    ).error,
  ).toBeNull();
  expect(
    (
      await admin()
        .from("quiz_attempts")
        .insert({
          user_id: s.id,
          unit_id: u2,
          questions: { not: "an array" },
          answers: [],
          score: 0,
          completed_at: new Date().toISOString(),
        })
    ).error,
  ).toBeNull();

  const { data, error } = await t.client.rpc("class_recent_attempts", { p_class_id: classId });
  expect(error).toBeNull();
  const rows = data as Recent[];
  const odd = rows.find((r) => r.unit_id === u1)!;
  // Positions are kept, so answers still line up; the good question loses its explanation.
  expect(odd.questions).toHaveLength(3);
  expect(odd.questions[0].explanation).toBeUndefined();
  expect(rows.find((r) => r.unit_id === u2)!.questions).toEqual([]);
});
