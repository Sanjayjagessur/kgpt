import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { adminClient, createTestUser, deleteTestStudent, signedInClient, type TestRole } from "./helpers/supabase";

// Database-level checks for parent links and reports. One browser project is enough.
test.skip(({ isMobile }) => isMobile || !adminClient(), "runs once, needs Supabase keys");
// Serial, with shared accounts: Supabase rate-limits sign-ins per IP.
test.describe.configure({ mode: "serial", timeout: 600_000 });

type User = { id: string; email: string; password: string; client: SupabaseClient };
type LinkInfo = { token: string; createdAt: string; consents: { parentName: string; consentedAt: string }[] };

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const created: string[] = [];
test.afterAll(async () => {
  await Promise.all(created.map((id) => deleteTestStudent(id)));
});

async function user(tag: string, role: TestRole = "student", displayName = "Aisha"): Promise<User> {
  const u = (await createTestUser(`pl-${tag}`, role))!;
  created.push(u.id);
  await adminClient()!.from("profiles").update({ display_name: displayName, grade: 9 }).eq("id", u.id);
  return { ...u, client: await signedInClient(u.email, u.password) };
}

/** No session: what a parent's browser is to the database. */
function anon() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function myLink(s: User): Promise<LinkInfo> {
  const { data, error } = await s.client.rpc("my_parent_link");
  expect(error).toBeNull();
  return data as LinkInfo;
}

async function confirm(token: string, name = "Mrs Test"): Promise<string> {
  const { data, error } = await anon().rpc("confirm_parent", { p_token: token, p_parent_name: name });
  expect(error).toBeNull();
  return data as string;
}

function report(token: string, consentId: string) {
  return anon().rpc("parent_report_by_token", { p_token: token, p_consent_id: consentId });
}

/** A teacher with an approved maths application, so create_class works. */
async function teacher(tag: string): Promise<User> {
  const t = await user(`${tag}-t`, "teacher", "Teacher");
  const { data: school } = await adminClient()!.from("schools").select("id").limit(1).single();
  const { error } = await adminClient()!.from("teacher_applications").insert({
    user_id: t.id,
    full_name: "Test Teacher",
    school_id: school!.id,
    subjects: ["mathematics"],
    status: "approved",
  });
  expect(error).toBeNull();
  await adminClient()!.from("profiles").update({ school_id: school!.id }).eq("id", t.id);
  return t;
}

async function classWith(t: User, students: User[]): Promise<string> {
  const { data, error } = await t.client.rpc("create_class", {
    p_name: "Grade 9 Parents",
    p_subject_id: "mathematics",
    p_grade: 9,
    p_academic_year: 2026,
  });
  expect(error).toBeNull();
  const row = (data as { id: string; join_code: string }[])[0];
  for (const s of students) {
    expect((await s.client.rpc("join_class", { p_code: row.join_code })).error).toBeNull();
  }
  return row.id;
}

let shared: Promise<{ t: User; a: User; b: User; classId: string }> | null = null;
/** One teacher, two students in one class, shared by the file to save sign-ins. */
function setup() {
  shared ??= (async () => {
    const t = await teacher("shared");
    const a = await user("a");
    const b = await user("b", "student", "Ravi");
    return { t, a, b, classId: await classWith(t, [a, b]) };
  })();
  return shared;
}

test("my_parent_link creates one link and returns the same token twice", async () => {
  const { a } = await setup();
  const first = await myLink(a);
  expect(first.token).toMatch(TOKEN_RE);
  expect((await myLink(a)).token).toBe(first.token);
});

test("a teacher cannot call my_parent_link", async () => {
  const { t } = await setup();
  const { error } = await t.client.rpc("my_parent_link");
  expect(error?.message).toContain("not_allowed");
});

test("parent_link_state: valid with first name; unknown token invalid", async () => {
  const { a } = await setup();
  const { token } = await myLink(a);
  const { data, error } = await anon().rpc("parent_link_state", { p_token: token });
  expect(error).toBeNull();
  expect(data).toEqual({ valid: true, firstName: "Aisha" });
  const unknown = await anon().rpc("parent_link_state", { p_token: "x".repeat(43) });
  expect(unknown.data).toEqual({ valid: false, firstName: null });
});

test("confirm_parent rejects blank and 81-character names", async () => {
  const { a } = await setup();
  const { token } = await myLink(a);
  for (const name of ["   ", "n".repeat(81)]) {
    const { error } = await anon().rpc("confirm_parent", { p_token: token, p_parent_name: name });
    expect(error?.message).toContain("invalid_name");
  }
});

test("confirm_parent rejects an unknown token", async () => {
  const { error } = await anon().rpc("confirm_parent", { p_token: "y".repeat(43), p_parent_name: "Someone" });
  expect(error?.message).toContain("invalid_link");
});

test("report needs the consent of that link", async () => {
  const { a, b } = await setup();
  const tokenA = (await myLink(a)).token;
  const consentB = await confirm((await myLink(b)).token);
  expect((await report(tokenA, consentB)).data).toBeNull();
  expect((await report(tokenA, crypto.randomUUID())).data).toBeNull();
  const consentA = await confirm(tokenA);
  const { data, error } = await report(tokenA, consentA);
  expect(error).toBeNull();
  expect((data as { firstName: string }).firstName).toBe("Aisha");
});

test("replacing a link stops the old token and old consent", async () => {
  const s = await user("replace");
  const old = (await myLink(s)).token;
  const oldConsent = await confirm(old);
  const { data, error } = await s.client.rpc("replace_parent_link");
  expect(error).toBeNull();
  const fresh = (data as LinkInfo).token;
  expect(fresh).toMatch(TOKEN_RE);
  expect(fresh).not.toBe(old);
  expect((await anon().rpc("parent_link_state", { p_token: old })).data).toEqual({ valid: false, firstName: null });
  expect((await report(old, oldConsent)).data).toBeNull();
  expect((await report(fresh, oldConsent)).data).toBeNull();
  expect((data as LinkInfo).consents).toEqual([]);
});

test("a new student's report is all zeros", async () => {
  const s = await user("empty");
  const token = (await myLink(s)).token;
  const { data } = await report(token, await confirm(token));
  const r = data as Record<string, unknown>;
  expect(r).toMatchObject({ weekSeconds: 0, streakDays: 0, unitsMastered: 0, checks: [], workOn: [], focus: [], strengths: [], nextExamOn: null });
  expect(r.unitsTotal as number).toBeGreaterThanOrEqual(0);
  expect(r.madeOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  // Nothing private or identifying beyond the first name and grade.
  expect(Object.keys(r).sort()).toEqual(
    [
      "checks", "firstName", "focus", "grade", "madeOn", "nextExamOn", "standing", "streakDays", "strengths",
      "unitsMastered", "unitsTotal", "weekSeconds", "weekSecondsPrev", "workOn",
    ].sort(),
  );
});

test("report counts this week's study and the streak", async () => {
  const s = await user("study");
  const day = (offset: number) =>
    new Date(Date.now() + 4 * 3600_000 - offset * 86400_000).toISOString().slice(0, 10); // Mauritius is UTC+4
  const { error } = await adminClient()!.from("study_days").insert([
    { user_id: s.id, day: day(0), seconds: 600 },
    { user_id: s.id, day: day(1), seconds: 300 },
    { user_id: s.id, day: day(9), seconds: 999 }, // outside the week, breaks nothing
  ]);
  expect(error).toBeNull();
  const token = (await myLink(s)).token;
  const { data } = await report(token, await confirm(token));
  expect(data).toMatchObject({ weekSeconds: 900, weekSecondsPrev: 999, streakDays: 2 });
});

test("report lists checks and topics to work on", async () => {
  const s = await user("topics");
  const { data: units } = await adminClient()!
    .from("units")
    .select("id")
    .eq("subject_id", "mathematics")
    .eq("grade", 9)
    .order("position")
    .limit(4);
  const [u1, u2, u3, u4] = (units ?? []).map((u) => u.id as string);
  await adminClient()!.from("student_subjects").insert({ user_id: s.id, subject_id: "mathematics" });
  await adminClient()!.from("topic_mastery").insert([
    { user_id: s.id, unit_id: u1, level: "learning", score: 40 },
    { user_id: s.id, unit_id: u2, level: "learning", score: 20 },
    { user_id: s.id, unit_id: u3, level: "mastered", score: 95 },
    { user_id: s.id, unit_id: u4, level: "learning", score: 60 },
  ]);
  // Topics to work on come from results: 40% then 85% is no longer weak; 60% is fine.
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const quiz = (unit_id: string, score: number, days = 0) => ({ user_id: s.id, unit_id, questions: [], score, completed_at: ago(days) });
  await adminClient()!
    .from("quiz_attempts")
    .insert([quiz(u1, 40), quiz(u2, 20), quiz(u3, 40, 2), quiz(u3, 85), quiz(u4, 60)]);
  await adminClient()!.from("student_exams").insert({ user_id: s.id, label: "private words", exam_date: "2099-01-01" });
  await adminClient()!.from("check_attempts").insert({
    user_id: s.id,
    unit_id: u1,
    locale: "en",
    questions: [],
    answers: [],
    result: { lessons: [{ position: 1, status: "known" }, { position: 2, status: "learn" }], prerequisites: [] },
    completed_at: new Date().toISOString(),
  });
  const token = (await myLink(s)).token;
  const { data } = await report(token, await confirm(token));
  const r = data as { unitsMastered: number; unitsTotal: number; workOn: { score: number }[]; checks: { known: number; total: number }[] };
  expect(r.unitsMastered).toBe(1);
  expect(r.unitsTotal).toBeGreaterThanOrEqual(4);
  expect(r.workOn.map((w) => w.score)).toEqual([20, 40]);
  expect(JSON.stringify(data)).not.toContain("private words");
  expect(data).toMatchObject({ nextExamOn: "2099-01-01", standing: [{ subjectId: "mathematics", level: "getting_there", mastered: 1 }] });
  // The student sees exactly the same topics, strengths and levels as the parent.
  const mine = await s.client.rpc("my_progress_insights");
  expect(mine.error).toBeNull();
  const { standing, focus, strengths } = data as Record<string, unknown>;
  expect(mine.data).toEqual({ standing, focus, strengths });
  expect((await anon().rpc("my_progress_insights")).error).not.toBeNull();
  expect(r.checks).toHaveLength(1);
  expect(r.checks[0]).toMatchObject({ known: 1, total: 2 });
});

test("opening the page state does not connect", async () => {
  const { t, b, classId } = await setup();
  const fresh = await user("connect");
  const { data: cls } = await t.client.from("classes").select("join_code").eq("id", classId).single();
  expect((await fresh.client.rpc("join_class", { p_code: cls!.join_code })).error).toBeNull();
  const token = (await myLink(fresh)).token;
  await anon().rpc("parent_link_state", { p_token: token });
  const status = async () => {
    const { data, error } = await t.client.rpc("class_parent_status", { p_class_id: classId });
    expect(error).toBeNull();
    return new Map((data as { student_id: string; connected: boolean }[]).map((r) => [r.student_id, r.connected]));
  };
  expect((await status()).get(fresh.id)).toBe(false);
  await confirm(token);
  expect((await status()).get(fresh.id)).toBe(true);
  expect((await status()).has(b.id)).toBe(true);
});

test("class_student_report: own class member ok; others refused", async () => {
  const { t, a, classId } = await setup();
  const ok = await t.client.rpc("class_student_report", { p_class_id: classId, p_student_id: a.id });
  expect(ok.error).toBeNull();
  const okData = ok.data as { firstName: string; link: string; connected: boolean };
  expect(okData.firstName).toBe("Aisha");
  expect(okData.link).toMatch(TOKEN_RE);
  expect(typeof okData.connected).toBe("boolean");

  const other = await teacher("other");
  const notMine = await other.client.rpc("class_student_report", { p_class_id: classId, p_student_id: a.id });
  expect(notMine.error?.message).toContain("not_allowed");
  const statusNotMine = await other.client.rpc("class_parent_status", { p_class_id: classId });
  expect(statusNotMine.error?.message).toContain("not_allowed");

  const outsider = await user("outsider");
  const nonMember = await t.client.rpc("class_student_report", { p_class_id: classId, p_student_id: outsider.id });
  expect(nonMember.error?.message).toContain("not_allowed");

  const removed = await user("removed");
  const { data: cls } = await t.client.from("classes").select("join_code").eq("id", classId).single();
  await removed.client.rpc("join_class", { p_code: cls!.join_code });
  await t.client.rpc("remove_class_member", { p_class_id: classId, p_student_id: removed.id });
  const gone = await t.client.rpc("class_student_report", { p_class_id: classId, p_student_id: removed.id });
  expect(gone.error?.message).toContain("not_allowed");
});

test("ministry_insights returns parentsConnected as null or a number of at least 5", async () => {
  const admin = await user("ministry", "ministry_admin", "Officer");
  const { data, error } = await admin.client.rpc("ministry_insights", { p_days: 30 });
  expect(error).toBeNull();
  const v = (data as { parentsConnected?: number | null }).parentsConnected;
  expect(v === null || (typeof v === "number" && v >= 5)).toBe(true);
  expect(data).toHaveProperty("parentsConnected");
});

test("anon cannot read parent_links", async () => {
  const { data, error } = await anon().from("parent_links").select("*").limit(1);
  expect(error).toBeNull();
  expect(data).toEqual([]);
});

test("a teacher cannot pull reports from an ended class", async () => {
  const t = await teacher("ended");
  const s = await user("ended-s");
  const classId = await classWith(t, [s]);
  expect((await t.client.rpc("archive_class", { p_class_id: classId })).error).toBeNull();
  const { error } = await t.client.rpc("class_student_report", { p_class_id: classId, p_student_id: s.id });
  expect(error?.message).toContain("not_allowed");
});

test("a student cannot confirm as their own parent", async () => {
  const s = await user("self");
  const { token } = await myLink(s);
  const { error } = await s.client.rpc("confirm_parent", { p_token: token, p_parent_name: "Me" });
  expect(error?.message).toContain("not_allowed");
});
