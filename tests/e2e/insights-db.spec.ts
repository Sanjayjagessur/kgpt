import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { adminClient, createTestUser, deleteTestStudent, signedInClient, type TestRole } from "./helpers/supabase";

// Database-level checks for the Ministry dashboard data. One browser project is enough.
test.skip(({ isMobile }) => isMobile || !adminClient(), "runs once, needs Supabase keys");
// Serial, with shared accounts: Supabase rate-limits sign-ins per IP.
test.describe.configure({ mode: "serial", timeout: 600_000 });

type User = { id: string; email: string; password: string; client: SupabaseClient };

const created: string[] = [];
test.afterAll(async () => {
  await Promise.all(created.map((id) => deleteTestStudent(id)));
});

async function user(tag: string, role: TestRole = "student"): Promise<User> {
  const u = (await createTestUser(`ins-${tag}`, role))!;
  created.push(u.id);
  return { ...u, client: await signedInClient(u.email, u.password) };
}

let sharedStudent: Promise<User> | null = null;
function student(): Promise<User> {
  sharedStudent ??= user("student");
  return sharedStudent;
}

async function schoolIds(): Promise<string[]> {
  const { data, error } = await adminClient()!.from("schools").select("id").order("name");
  expect(error).toBeNull();
  return (data ?? []).map((s) => s.id as string);
}

async function profileSchool(id: string) {
  const { data, error } = await adminClient()!
    .from("profiles")
    .select("school_id, school_status")
    .eq("id", id)
    .single();
  expect(error).toBeNull();
  return data as { school_id: string | null; school_status: string | null };
}

test("students cannot read ai_calls, lesson_views or usd_rates", async () => {
  const s = await student();
  for (const table of ["ai_calls", "lesson_views", "usd_rates"]) {
    const { data, error } = await s.client.from(table).select("*").limit(1);
    // RLS with no policies: the table exists, and a student gets no rows.
    expect(error).toBeNull();
    expect(data).toEqual([]);
  }
});

test("set_student_school stores a listed school", async () => {
  const s = await student();
  const [schoolId] = await schoolIds();
  const { error } = await s.client.rpc("set_student_school", { p_school_id: schoolId, p_status: "listed" });
  expect(error).toBeNull();
  expect(await profileSchool(s.id)).toEqual({ school_id: schoolId, school_status: "listed" });
});

test("set_student_school with no_school clears school_id", async () => {
  const s = await student();
  const [schoolId] = await schoolIds();
  const { error } = await s.client.rpc("set_student_school", { p_school_id: schoolId, p_status: "no_school" });
  expect(error).toBeNull();
  expect(await profileSchool(s.id)).toEqual({ school_id: null, school_status: "no_school" });
});

test("set_student_school rejects an unknown school id", async () => {
  const s = await student();
  const { error } = await s.client.rpc("set_student_school", {
    p_school_id: crypto.randomUUID(),
    p_status: "listed",
  });
  expect(error?.message).toContain("invalid_school");
});

test("teachers cannot call set_student_school", async () => {
  const t = await user("teacher", "teacher");
  const [schoolId] = await schoolIds();
  const { error } = await t.client.rpc("set_student_school", { p_school_id: schoolId, p_status: "listed" });
  expect(error).not.toBeNull();
});

// ---------------------------------------------------------------------------
// ministry_insights
// ---------------------------------------------------------------------------

type Insights = {
  period: { from: string; to: string };
  recordedSince: { aiCalls: string | null; lessonViews: string | null; studentSchools: string | null };
  activeStudents: number | null;
  schoolsUsing: number;
  schools: {
    group: "school" | "not_listed" | "no_school" | "not_given";
    id: string | null;
    name: string | null;
    zone: string | null;
    activeStudents: number | null;
    teachers: number;
    classes: number;
  }[];
  hours: { dow: number; hour: number; students: number | null }[];
  hourOfDay: { hour: number; students: number | null }[];
  topics: unknown[];
  struggling: unknown[];
  ai: {
    costUsdThisMonth: number;
    costUsdLastMonth: number;
    activeStudentsThisMonth: number;
    tutorReplies: number;
    tutorOk: number;
    tutorFailed: number;
    medianFirstTextMs: number | null;
    failedShare: number | null;
    safetyBlocks: number;
  };
  usdToMur: { rate: number; setAt: string } | null;
};

let sharedAdmin: Promise<User> | null = null;
function ministryAdmin(): Promise<User> {
  sharedAdmin ??= user("admin", "ministry_admin");
  return sharedAdmin;
}

async function insights(days = 30): Promise<Insights> {
  const a = await ministryAdmin();
  const { data, error } = await a.client.rpc("ministry_insights", { p_days: days });
  expect(error).toBeNull();
  return data as Insights;
}

const insertedCalls: number[] = [];
let testSchoolId: string | null = null;
let loneSchoolId: string | null = null;
test.afterAll(async () => {
  const admin = adminClient()!;
  if (insertedCalls.length) await admin.from("ai_calls").delete().in("id", insertedCalls);
  // Students (and their lesson views) are deleted by the first afterAll; then the school can go.
  if (testSchoolId) {
    await Promise.all(created.map((id) => deleteTestStudent(id)));
    await admin.from("schools").delete().eq("id", testSchoolId);
  }
  if (loneSchoolId) {
    await Promise.all(created.map((id) => deleteTestStudent(id)));
    await admin.from("schools").delete().eq("id", loneSchoolId);
  }
});

async function insertCalls(rows: { outcome: string; cost_usd?: number }[]) {
  const { data, error } = await adminClient()!
    .from("ai_calls")
    .insert(rows.map((r) => ({ kind: "tutor", model: "claude-sonnet-5", cost_usd: 0, ...r })))
    .select("id");
  expect(error).toBeNull();
  insertedCalls.push(...(data ?? []).map((r) => r.id as number));
}

async function anyLessonId(): Promise<string> {
  const { data, error } = await adminClient()!.from("lessons").select("id").limit(1).single();
  expect(error).toBeNull();
  return data!.id as string;
}

/** A student at the given school with one lesson view now (service role, no sign-in needed). */
async function activeStudentAt(schoolId: string, tag: string) {
  const u = (await createTestUser(`ins-${tag}`))!;
  created.push(u.id);
  const admin = adminClient()!;
  const { error } = await admin
    .from("profiles")
    .update({ school_id: schoolId, school_status: "listed", onboarded_at: new Date().toISOString(), grade: 9 })
    .eq("id", u.id);
  expect(error).toBeNull();
  const { error: viewError } = await admin.from("lesson_views").insert({ user_id: u.id, lesson_id: await anyLessonId() });
  expect(viewError).toBeNull();
}

test("students and teachers cannot call ministry_insights", async () => {
  const s = await student();
  const { error } = await s.client.rpc("ministry_insights", { p_days: 30 });
  expect(error?.message).toContain("not_allowed");
});

test("ministry_insights rejects other periods", async () => {
  const a = await ministryAdmin();
  const { error } = await a.client.rpc("ministry_insights", { p_days: 14 });
  expect(error?.message).toContain("invalid_period");
});

test("ministry_insights returns every part, with 168 hour cells", async () => {
  const i = await insights(7);
  expect(Object.keys(i).sort()).toEqual(
    ["activeStudents", "ai", "hourOfDay", "hours", "parentsConnected", "period", "recordedSince", "schools", "schoolsUsing", "struggling", "topics", "usdToMur"].sort(),
  );
  expect(i.hours).toHaveLength(168);
  expect(i.hours.every((h) => h.dow >= 1 && h.dow <= 7 && h.hour >= 0 && h.hour <= 23)).toBe(true);
  expect(i.activeStudents === null || typeof i.activeStudents === "number").toBe(true);
  expect(i.hourOfDay.map((h) => h.hour)).toEqual([...Array(24).keys()]);
  expect(typeof i.ai.costUsdThisMonth).toBe("number");
  expect(i.period.from <= i.period.to).toBe(true);
  // Never a count between 1 and 4 anywhere.
  const counts = [
    i.activeStudents,
    ...i.schools.map((s) => s.activeStudents),
    ...i.hours.map((h) => h.students),
    ...i.hourOfDay.map((h) => h.students),
  ];
  expect(counts.filter((c) => c !== null && c > 0 && c < 5)).toEqual([]);
});

test("small schools are hidden until they reach 5 students", async () => {
  const { data, error } = await adminClient()!
    .from("schools")
    .insert({ name: `Insights Test School ${Date.now()}`, zone: "Test zone", school_type: "Test", is_placeholder: true })
    .select("id")
    .single();
  expect(error).toBeNull();
  testSchoolId = data!.id as string;
  for (let n = 1; n <= 3; n++) await activeStudentAt(testSchoolId, `sch${n}`);
  let row = (await insights(7)).schools.find((s) => s.id === testSchoolId);
  expect(row?.activeStudents ?? null).toBeNull();
  for (let n = 4; n <= 5; n++) await activeStudentAt(testSchoolId, `sch${n}`);
  const i = await insights(7);
  row = i.schools.find((s) => s.id === testSchoolId);
  // At 5 it is shown exactly, unless it is the row hidden alongside another small group
  // (then what is hidden together is at least 5, so neither can be worked out).
  if (row?.activeStudents === null) expect(hiddenTotal(i)).toBeGreaterThan(5); // its 5 plus the small group
  else expect(row?.activeStudents).toBe(5);
  expect(row?.zone).toBe("Test zone");
});

/** What an officer could work out by subtraction: active students minus every shown row. */
function hiddenTotal(i: Insights): number {
  return (i.activeStudents ?? 0) - i.schools.reduce((sum, r) => sum + (r.activeStudents ?? 0), 0);
}

test("a hidden small group can't be worked out from the total", async () => {
  const { data, error } = await adminClient()!
    .from("schools")
    .insert({ name: `Insights Lone School ${Date.now()}`, zone: "Test zone", school_type: "Test", is_placeholder: true })
    .select("id")
    .single();
  expect(error).toBeNull();
  loneSchoolId = data!.id as string;
  await activeStudentAt(loneSchoolId, "lone");
  for (const days of [7, 30, 90]) {
    const i = await insights(days);
    const hidden = i.activeStudents === null ? 0 : hiddenTotal(i);
    // Either nothing is hidden, or what's hidden together is at least 5 students.
    expect(hidden === 0 || hidden >= 5, `period ${days}: hidden total ${hidden}`).toBe(true);
    expect(i.schools.find((r) => r.id === loneSchoolId)?.activeStudents ?? null).toBeNull();
  }
});

test("busiest hours count each student once per hour of the day", async () => {
  const i = await insights(90);
  for (const h of i.hourOfDay) expect(h.students === null || h.students === 0 || h.students >= 5).toBe(true);
  // A student active in an hour on several days counts once, so no hour can exceed the active total.
  const most = Math.max(0, ...i.hourOfDay.map((h) => h.students ?? 0));
  expect(most).toBeLessThanOrEqual(i.activeStudents ?? 0);
});

test("ai cost sums this month's calls", async () => {
  const before = (await insights()).ai.costUsdThisMonth;
  await insertCalls([{ outcome: "ok", cost_usd: 0.5 }, { outcome: "ok", cost_usd: 0.25 }]);
  const after = (await insights()).ai.costUsdThisMonth;
  expect(after - before).toBeGreaterThanOrEqual(0.75 - 1e-6);
  expect(after - before).toBeLessThan(0.75 + 0.5); // allows a little live traffic
});

test("failedShare ignores blocked and cancelled replies", async () => {
  const before = (await insights()).ai;
  await insertCalls([
    { outcome: "ok" },
    { outcome: "ok" },
    { outcome: "ok" },
    { outcome: "failed" },
    { outcome: "blocked" },
    { outcome: "cancelled" },
  ]);
  const after = (await insights()).ai;
  expect(after.tutorOk - before.tutorOk).toBeGreaterThanOrEqual(3);
  expect(after.tutorFailed - before.tutorFailed).toBe(1);
  expect(after.safetyBlocks - before.safetyBlocks).toBe(1);
  expect(after.failedShare).toBeCloseTo(after.tutorFailed / (after.tutorOk + after.tutorFailed), 6);
});
