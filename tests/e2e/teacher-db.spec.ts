import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { adminClient, createTestUser, deleteTestStudent, signedInClient, type TestRole } from "./helpers/supabase";

// Database-level checks for the teacher app (Phase 0). One browser project is enough.
test.skip(({ isMobile }) => isMobile || !adminClient(), "runs once, needs Supabase keys");
// Serial, with shared accounts: Supabase rate-limits sign-ins per IP.
test.describe.configure({ mode: "serial", timeout: 600_000 });

type User = { id: string; email: string; password: string; client: SupabaseClient };

const created: string[] = [];
test.afterAll(async () => {
  await Promise.all(created.map((id) => deleteTestStudent(id)));
});

async function user(tag: string, role: TestRole = "student"): Promise<User> {
  const u = (await createTestUser(`tdb-${tag}`, role))!;
  created.push(u.id);
  return { ...u, client: await signedInClient(u.email, u.password) };
}

async function anySchoolId(client: SupabaseClient): Promise<string> {
  const { data, error } = await client.from("schools").select("id").order("name").limit(1).single();
  expect(error).toBeNull();
  return data!.id as string;
}

async function apply(client: SupabaseClient, overrides: Record<string, unknown> = {}) {
  return client.rpc("submit_teacher_application", {
    p_full_name: "Test Teacher",
    p_school_id: await anySchoolId(client),
    p_subjects: ["mathematics"],
    p_staff_number: null,
    p_note: null,
    ...overrides,
  });
}

function decide(client: SupabaseClient, id: string, decision: string, reason: string | null = null) {
  return client.rpc("decide_teacher_application", { p_application_id: id, p_decision: decision, p_reason: reason });
}

let sharedAdmin: Promise<User> | null = null;
/** One Ministry admin shared by the whole file. */
function ministryAdmin(): Promise<User> {
  sharedAdmin ??= user("admin", "ministry_admin");
  return sharedAdmin;
}

const sharedTeachers = new Map<string, Promise<{ teacher: User; admin: User }>>();
/** A teacher approved through the real flow, shared per slot ("a", "b") to save sign-ins. */
function sharedTeacher(slot: "a" | "b") {
  if (!sharedTeachers.has(slot)) sharedTeachers.set(slot, approvedTeacher(`shared-${slot}`));
  return sharedTeachers.get(slot)!;
}

/** An approved teacher (through the real application flow) plus the admin who approved them. */
async function approvedTeacher(tag: string, subjects = ["mathematics"]) {
  const teacher = await user(`${tag}-t`);
  const admin = await ministryAdmin();
  const { data: appId, error } = await apply(teacher.client, { p_subjects: subjects });
  expect(error).toBeNull();
  const { error: decideError } = await decide(admin.client, appId as string, "approved");
  expect(decideError).toBeNull();
  // Refresh the session so the new role is the one the database sees.
  teacher.client = await signedInClient(teacher.email, teacher.password);
  return { teacher, admin };
}

test.describe("teacher applications", () => {
  test("student submits an application and sees only their own", async () => {
    const a = await user("app-a");
    const b = await user("app-b");
    const { data: id, error } = await apply(a.client);
    expect(error).toBeNull();
    expect(typeof id).toBe("string");
    const { data: mine } = await a.client.from("teacher_applications").select("id,status");
    expect(mine).toEqual([{ id, status: "pending" }]);
    const { data: theirs } = await b.client.from("teacher_applications").select("id");
    expect(theirs).toEqual([]);
  });

  test("second submit while pending is refused", async () => {
    const a = await user("app-twice");
    expect((await apply(a.client)).error).toBeNull();
    const { error } = await apply(a.client);
    expect(error?.message).toContain("invalid_state");
  });

  test("invalid input is refused", async () => {
    const a = await user("app-invalid");
    expect((await apply(a.client, { p_subjects: ["astrology"] })).error?.message).toContain("invalid_input");
    expect((await apply(a.client, { p_subjects: [] })).error?.message).toContain("invalid_input");
    expect(
      (await apply(a.client, { p_school_id: "00000000-0000-0000-0000-000000000000" })).error?.message,
    ).toContain("invalid_input");
  });

  test("students cannot write applications, audit log or schools directly", async () => {
    const a = await user("app-direct");
    const schoolId = await anySchoolId(a.client);
    const { error: appError } = await a.client
      .from("teacher_applications")
      .insert({ user_id: a.id, full_name: "Forged", school_id: schoolId, subjects: ["mathematics"], status: "approved" });
    expect(appError).not.toBeNull();
    const { error: auditError } = await a.client
      .from("audit_log")
      .insert({ actor_id: a.id, action: "forged", target_type: "x" });
    expect(auditError).not.toBeNull();
    const { error: schoolError } = await a.client
      .from("schools")
      .insert({ name: "Forged", zone: "Z", school_type: "T" });
    expect(schoolError).not.toBeNull();
    // A pending application cannot be flipped to approved by its owner.
    const { data: id } = await apply(a.client);
    await a.client.from("teacher_applications").update({ status: "approved" }).eq("id", id);
    const { data: row } = await a.client.from("teacher_applications").select("status").eq("id", id).single();
    expect(row?.status).toBe("pending");
  });

  test("only ministry admins can decide", async () => {
    const applicant = await user("dec-applicant");
    const student = await user("dec-student");
    const { teacher } = await sharedTeacher("a");
    const { data: id } = await apply(applicant.client);
    expect((await decide(student.client, id as string, "approved")).error?.message).toContain("not_allowed");
    expect((await decide(teacher.client, id as string, "approved")).error?.message).toContain("not_allowed");
  });

  test("approval makes the account a teacher at that school", async () => {
    const applicant = await user("approve");
    const admin = await ministryAdmin();
    const schoolId = await anySchoolId(applicant.client);
    const { data: id } = await apply(applicant.client, { p_school_id: schoolId });
    expect((await decide(admin.client, id as string, "approved")).error).toBeNull();
    const { data: profile } = await adminClient()!.from("profiles").select("role,school_id").eq("id", applicant.id).single();
    expect(profile).toEqual({ role: "teacher", school_id: schoolId });
    const { data: audit } = await admin.client
      .from("audit_log")
      .select("action,details")
      .eq("target_id", id as string)
      .eq("action", "application.decided");
    expect(audit).toHaveLength(1);
    expect((audit![0].details as { decision: string }).decision).toBe("approved");
  });

  test("reject and needs_info require a reason", async () => {
    const applicant = await user("reason");
    const admin = await ministryAdmin();
    const { data: id } = await apply(applicant.client);
    expect((await decide(admin.client, id as string, "rejected", "")).error?.message).toContain("reason_required");
    expect((await decide(admin.client, id as string, "needs_info", "   ")).error?.message).toContain("reason_required");
    expect((await decide(admin.client, id as string, "pending")).error?.message).toContain("invalid_input");
  });

  test("resubmit after needs_info returns to pending and clears the reason", async () => {
    const applicant = await user("resubmit");
    const admin = await ministryAdmin();
    const { data: id } = await apply(applicant.client);
    expect((await decide(admin.client, id as string, "needs_info", "Please add your staff number")).error).toBeNull();
    const { data: before } = await applicant.client
      .from("teacher_applications")
      .select("status,decision_reason")
      .single();
    expect(before).toEqual({ status: "needs_info", decision_reason: "Please add your staff number" });
    const { data: sameId, error } = await apply(applicant.client, { p_staff_number: "T-1234" });
    expect(error).toBeNull();
    expect(sameId).toBe(id);
    const { data: after } = await applicant.client
      .from("teacher_applications")
      .select("status,decision_reason,decided_by,staff_number")
      .single();
    expect(after).toEqual({ status: "pending", decision_reason: null, decided_by: null, staff_number: "T-1234" });
  });

  test("simultaneous decisions: the second fails", async () => {
    const applicant = await user("race");
    const admin1 = await ministryAdmin();
    const admin2 = await user("race-a2", "ministry_admin");
    const { data: id } = await apply(applicant.client);
    const results = await Promise.all([
      decide(admin1.client, id as string, "approved"),
      decide(admin2.client, id as string, "rejected", "Not a teacher"),
    ]);
    const failures = results.filter((r) => r.error);
    expect(results.filter((r) => !r.error)).toHaveLength(1);
    expect(failures).toHaveLength(1);
    expect(failures[0].error?.message).toContain("invalid_state");
  });

  test("a rejection is final: the applicant cannot resubmit", async () => {
    const applicant = await user("rejected-final");
    const admin = await ministryAdmin();
    const { data: id } = await apply(applicant.client);
    expect((await decide(admin.client, id as string, "rejected", "Not on the staff list")).error).toBeNull();
    const { error } = await apply(applicant.client, { p_staff_number: "T-1" });
    expect(error?.message).toContain("invalid_state");
    const { data: row } = await applicant.client.from("teacher_applications").select("status").single();
    expect(row?.status).toBe("rejected");
  });

  test("teacher cannot submit an application", async () => {
    const { teacher } = await sharedTeacher("a");
    const { error } = await apply(teacher.client);
    expect(error?.message).toContain("not_allowed");
  });
});

// ---------------------------------------------------------------------------
// Classes and membership
// ---------------------------------------------------------------------------
const CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;

async function createClass(client: SupabaseClient, subject = "mathematics") {
  const { data, error } = await client.rpc("create_class", {
    p_name: "Grade 9 Blue",
    p_subject_id: subject,
    p_grade: 9,
    p_academic_year: 2026,
  });
  return { row: (data as { id: string; join_code: string }[] | null)?.[0], error };
}

function join(client: SupabaseClient, code: string) {
  return client.rpc("join_class", { p_code: code });
}

test.describe("classes", () => {
  test("teacher creates a class and gets an 8-character code", async () => {
    const { teacher } = await sharedTeacher("a");
    const { row, error } = await createClass(teacher.client);
    expect(error).toBeNull();
    expect(row?.join_code).toMatch(CODE_RE);
  });

  test("teacher cannot create a class for a subject they did not apply for", async () => {
    const { teacher } = await sharedTeacher("a");
    const { error } = await createClass(teacher.client, "physics");
    expect(error?.message).toContain("subject_not_allowed");
  });

  test("student and ministry admin cannot create classes", async () => {
    const student = await user("cls-student");
    const admin = await ministryAdmin();
    expect((await createClass(student.client)).error?.message).toContain("not_allowed");
    expect((await createClass(admin.client)).error?.message).toContain("not_allowed");
  });

  test("student joins with a loosely typed code", async () => {
    const { teacher } = await sharedTeacher("a");
    const { row } = await createClass(teacher.client);
    const code = row!.join_code;
    for (const typed of [
      code.toLowerCase(),
      `${code.slice(0, 4)}-${code.slice(4)}`,
      ` ${code.toLowerCase().split("").join(" ")}`,
    ]) {
      const student = await user("cls-loose-s");
      const { data, error } = await join(student.client, typed);
      expect(error).toBeNull();
      expect(data).toHaveLength(1);
      expect(data![0]).toMatchObject({ class_id: row!.id, class_name: "Grade 9 Blue", subject_id: "mathematics", grade: 9, teacher_name: "Test Teacher" });
    }
  });

  test("joining twice keeps one membership", async () => {
    const { teacher } = await sharedTeacher("a");
    const { row } = await createClass(teacher.client);
    const student = await user("cls-twice-s");
    expect((await join(student.client, row!.join_code)).data).toHaveLength(1);
    expect((await join(student.client, row!.join_code)).data).toHaveLength(1);
    const { data: members } = await student.client.from("class_members").select("class_id");
    expect(members).toHaveLength(1);
  });

  test("unknown code returns nothing", async () => {
    const student = await user("cls-unknown");
    const { data, error } = await join(student.client, "ZZZZZZZZ");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  test("archived class cannot be joined; my_classes shows it as archived", async () => {
    const { teacher } = await sharedTeacher("a");
    const { row } = await createClass(teacher.client);
    const member = await user("cls-archive-m");
    await join(member.client, row!.join_code);
    expect((await teacher.client.rpc("archive_class", { p_class_id: row!.id })).error).toBeNull();
    const late = await user("cls-archive-late");
    expect((await join(late.client, row!.join_code)).error?.message).toContain("class_archived");
    const { data: mine } = await member.client.rpc("my_classes");
    expect(mine).toHaveLength(1);
    expect(mine![0]).toMatchObject({ class_id: row!.id, archived: true, teacher_name: "Test Teacher" });
  });

  test("teacher accounts cannot join classes", async () => {
    const { teacher } = await sharedTeacher("a");
    const { teacher: other } = await sharedTeacher("b");
    const { row } = await createClass(teacher.client);
    expect((await join(other.client, row!.join_code)).error?.message).toContain("not_student");
  });

  test("teacher sees own roster, not another teacher's", async () => {
    const { teacher } = await sharedTeacher("a");
    const { teacher: other } = await sharedTeacher("b");
    const { row } = await createClass(teacher.client);
    const student = await user("cls-roster-s");
    await adminClient()!.from("profiles").update({ display_name: "Roster Kid", grade: 9 }).eq("id", student.id);
    await join(student.client, row!.join_code);
    const { data: roster, error } = await teacher.client.rpc("class_roster", { p_class_id: row!.id });
    expect(error).toBeNull();
    expect(roster).toHaveLength(1);
    expect(roster![0]).toMatchObject({ student_id: student.id, display_name: "Roster Kid", grade: 9 });
    expect((await other.client.rpc("class_roster", { p_class_id: row!.id })).error?.message).toContain("not_allowed");
    // The other teacher cannot see the class row either.
    const { data: classes } = await other.client.from("classes").select("id").eq("id", row!.id);
    expect(classes).toEqual([]);
  });

  test("teacher cannot read a student's chats or profile directly", async () => {
    const { teacher } = await sharedTeacher("a");
    const { row } = await createClass(teacher.client);
    const student = await user("cls-privacy-s");
    await join(student.client, row!.join_code);
    await student.client.from("chats").insert({ user_id: student.id });
    const { data: chats } = await teacher.client.from("chats").select("id").eq("user_id", student.id);
    expect(chats).toEqual([]);
    const { data: profiles } = await teacher.client.from("profiles").select("id").eq("id", student.id);
    expect(profiles).toEqual([]);
  });

  test("student leaves; teacher removes", async () => {
    const { teacher } = await sharedTeacher("a");
    const { row } = await createClass(teacher.client);
    const leaver = await user("cls-leave-s1");
    const removed = await user("cls-leave-s2");
    await join(leaver.client, row!.join_code);
    await join(removed.client, row!.join_code);
    expect((await leaver.client.rpc("leave_class", { p_class_id: row!.id })).error).toBeNull();
    expect(
      (await teacher.client.rpc("remove_class_member", { p_class_id: row!.id, p_student_id: removed.id })).error,
    ).toBeNull();
    const { data: roster } = await teacher.client.rpc("class_roster", { p_class_id: row!.id });
    expect(roster).toEqual([]);
    expect((await removed.client.rpc("my_classes")).data).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Ministry overview
// ---------------------------------------------------------------------------
type Overview = {
  schools: { real: number; placeholder: number };
  teachers: number;
  students: number;
  classes: number;
  pendingApplications: number;
  activeStudentsByWeek: { weekStart: string; count: number }[];
  teachersSignedInLast7Days: number;
};

test.describe("ministry overview", () => {
  test("ministry overview: admin only", async () => {
    const student = await user("ov-student");
    const { teacher } = await sharedTeacher("a");
    expect((await student.client.rpc("ministry_overview")).error?.message).toContain("not_allowed");
    expect((await teacher.client.rpc("ministry_overview")).error?.message).toContain("not_allowed");
  });

  test("ministry overview counts", async () => {
    const admin = await ministryAdmin();
    const { data: before, error } = await admin.client.rpc("ministry_overview");
    expect(error).toBeNull();
    const o = before as Overview;
    expect(o.activeStudentsByWeek).toHaveLength(8);
    const weeks = o.activeStudentsByWeek.map((w) => w.weekStart);
    expect([...weeks].sort()).toEqual(weeks);
    for (const n of [o.schools.real, o.schools.placeholder, o.teachers, o.students, o.classes, o.pendingApplications, o.teachersSignedInLast7Days]) {
      expect(n).toBeGreaterThanOrEqual(0);
    }
    expect(o.schools.placeholder).toBeGreaterThanOrEqual(6);
    const applicant = await user("ov-applicant");
    await apply(applicant.client);
    const { data: after } = await admin.client.rpc("ministry_overview");
    expect((after as Overview).pendingApplications).toBe(o.pendingApplications + 1);
  });

  test("active students count only students who studied", async () => {
    const admin = await ministryAdmin();
    const { teacher } = await sharedTeacher("a");
    const idle = await user("ov-idle");
    const studying = await user("ov-studying");
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Indian/Mauritius" });
    const thisWeek = async () => {
      const { data } = await admin.client.rpc("ministry_overview");
      return (data as Overview).activeStudentsByWeek.at(-1)!.count;
    };
    const before = await thisWeek();
    await adminClient()!.from("study_days").insert([
      { user_id: teacher.id, day: today, seconds: 600 },
      { user_id: idle.id, day: today, seconds: 0 },
    ]);
    expect(await thisWeek()).toBe(before);
    await adminClient()!.from("study_days").insert({ user_id: studying.id, day: today, seconds: 600 });
    expect(await thisWeek()).toBe(before + 1);
  });
});
