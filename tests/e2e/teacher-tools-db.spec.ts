import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { adminClient, createTestUser, deleteTestStudent, signedInClient, type TestRole } from "./helpers/supabase";

// Database-level checks for teacher tools: saved resources, student progress, AI usage.
test.skip(({ isMobile }) => isMobile || !adminClient(), "runs once, needs Supabase keys");
test.describe.configure({ mode: "serial", timeout: 600_000 });

type User = { id: string; client: SupabaseClient };
const created: string[] = [];
const admin = () => adminClient()!;
const UNIT = "7205dfce-01e5-5bb2-9e35-bf1caa69124d"; // Grade 9 maths, unit 1

let teacher: User;
let other: User;
let student: User;
let classId: string;

async function user(tag: string, role: TestRole): Promise<User> {
  const u = (await createTestUser(`tt-${tag}`, role))!;
  created.push(u.id);
  await admin()
    .from("profiles")
    .update({ display_name: `Test ${tag}`, grade: 9 })
    .eq("id", u.id);
  return { id: u.id, client: await signedInClient(u.email, u.password) };
}

async function teacherUser(tag: string): Promise<User> {
  const t = await user(tag, "teacher");
  const { data: school } = await admin().from("schools").select("id").limit(1).single();
  const { error } = await admin()
    .from("teacher_applications")
    .insert({
      user_id: t.id,
      full_name: "Test Teacher",
      school_id: school!.id,
      subjects: ["mathematics"],
      status: "approved",
    });
  expect(error).toBeNull();
  await admin().from("profiles").update({ school_id: school!.id }).eq("id", t.id);
  return t;
}

test.beforeAll(async () => {
  teacher = await teacherUser("owner");
  other = await teacherUser("other");
  student = await user("student", "student");
  const { data, error } = await teacher.client.rpc("create_class", {
    p_name: "Tools class",
    p_subject_id: "mathematics",
    p_grade: 9,
    p_academic_year: 2026,
  });
  expect(error).toBeNull();
  classId = data[0].id;
  expect((await student.client.rpc("join_class", { p_code: data[0].join_code })).error).toBeNull();
});
test.afterAll(async () => {
  await Promise.all(created.map((id) => deleteTestStudent(id)));
});

const row = (teacherId: string, over: object = {}) => ({
  teacher_id: teacherId,
  kind: "test",
  title: "Term test",
  subject_id: "mathematics",
  grade: 9,
  ...over,
});

test("a teacher saves, reads, changes and deletes only their own resources", async () => {
  const saved = await teacher.client
    .from("teacher_resources")
    .insert(row(teacher.id, { class_id: classId }))
    .select()
    .single();
  expect(saved.error).toBeNull();
  const id = saved.data!.id;

  expect((await other.client.from("teacher_resources").select("id").eq("id", id)).data).toEqual([]);
  await other.client.from("teacher_resources").update({ title: "Hacked" }).eq("id", id);
  await other.client.from("teacher_resources").delete().eq("id", id);
  expect((await teacher.client.from("teacher_resources").select("title").eq("id", id).single()).data!.title).toBe(
    "Term test",
  );

  expect((await teacher.client.from("teacher_resources").update({ title: "New title" }).eq("id", id)).error).toBeNull();
  // Can't hand a row to someone else.
  expect(
    (await teacher.client.from("teacher_resources").update({ teacher_id: other.id }).eq("id", id)).error,
  ).not.toBeNull();
  expect((await teacher.client.from("teacher_resources").delete().eq("id", id).select()).data).toHaveLength(1);
});

test("students can't save resources, and no one can use another teacher's class or id", async () => {
  expect((await student.client.from("teacher_resources").insert(row(student.id))).error).not.toBeNull();
  expect((await other.client.from("teacher_resources").insert(row(teacher.id))).error).not.toBeNull();
  expect(
    (await other.client.from("teacher_resources").insert(row(other.id, { class_id: classId }))).error,
  ).not.toBeNull();
});

test("the class's teacher sees a student's lessons, mastery, study time and mock marks", async () => {
  const { data: lessons } = await admin().from("lessons").select("id").eq("unit_id", UNIT).order("position");
  const now = new Date().toISOString();
  const today = new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10);
  await admin()
    .from("lesson_progress")
    .insert({ user_id: student.id, lesson_id: lessons![0].id, status: "completed", completed_at: now });
  await admin().from("topic_mastery").insert({ user_id: student.id, unit_id: UNIT, level: "learning", score: 40 });
  await admin().from("study_days").insert({ user_id: student.id, day: today, seconds: 1200 });
  const { data: paper } = await admin()
    .from("mock_papers")
    .insert({ subject_id: "mathematics", grade: 9, content: {}, model: "test" })
    .select("id")
    .single();
  const mock = { user_id: student.id, paper_id: paper!.id, mode: "screen", submitted_at: now };
  const { error } = await admin()
    .from("mock_attempts")
    .insert([
      { ...mock, status: "marked", total: 54, grade: 5, result: { weakUnits: [{ unitId: UNIT, lost: 9 }] } },
      { ...mock, status: "submitted" },
    ]);
  expect(error).toBeNull();

  const res = await teacher.client.rpc("class_student_progress", { p_class_id: classId, p_student_id: student.id });
  expect(res.error).toBeNull();
  expect(res.data.name).toBe("Test student");
  expect(res.data.weekSeconds).toBe(1200);
  expect(res.data.lastStudied).toBe(today);
  expect(res.data.units[0]).toMatchObject({
    unitId: UNIT,
    lessons: lessons!.length,
    lessonsDone: 1,
    level: "learning",
  });
  expect(Number(res.data.units[0].score)).toBe(40);
  expect(res.data.mocks).toHaveLength(1);
  expect(res.data.mocks[0]).toMatchObject({ total: 54, grade: 5, weakUnits: [{ lost: 9 }] });
  await admin().from("mock_papers").delete().eq("id", paper!.id);
});

test("no one else can read a student's progress", async () => {
  const args = { p_class_id: classId, p_student_id: student.id };
  expect((await other.client.rpc("class_student_progress", args)).error?.message).toContain("not_allowed");
  expect((await student.client.rpc("class_student_progress", args)).error?.message).toContain("not_allowed");
  // Someone who isn't in the class gives nothing.
  const outsider = await teacher.client.rpc("class_student_progress", { p_class_id: classId, p_student_id: other.id });
  expect(outsider.error).toBeNull();
  expect(outsider.data).toBeNull();
});

test("only teachers log AI use, within sane limits", async () => {
  const call = {
    p_model: "e2e-teacher-tools",
    p_input: 10,
    p_cache_read: 0,
    p_cache_write: 0,
    p_output: 5,
    p_cost_usd: 0,
    p_duration_ms: 100,
    p_ok: true,
  };
  expect((await student.client.rpc("log_teacher_ai_call", call)).error?.message).toContain("not_allowed");
  expect((await teacher.client.rpc("log_teacher_ai_call", { ...call, p_cost_usd: 50 })).error?.message).toContain(
    "invalid_cost",
  );
  expect((await teacher.client.rpc("log_teacher_ai_call", call)).error).toBeNull();
  const { data } = await admin().from("ai_calls").delete().eq("model", "e2e-teacher-tools").select("kind,outcome");
  expect(data).toEqual([{ kind: "teacher_tool", outcome: "ok" }]);
});
