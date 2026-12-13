import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { adminClient, createTestUser, deleteTestStudent, signedInClient, type TestRole } from "./helpers/supabase";

// Database-level checks for the teacher app (Phase 0). One browser project is enough.
test.skip(({ isMobile }) => isMobile || !adminClient(), "runs once, needs Supabase keys");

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

/** An approved teacher (through the real application flow) plus the admin who approved them. */
async function approvedTeacher(tag: string, subjects = ["mathematics"]) {
  const teacher = await user(`${tag}-t`);
  const admin = await user(`${tag}-a`, "ministry_admin");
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
    const { teacher } = await approvedTeacher("dec-teacher");
    const { data: id } = await apply(applicant.client);
    expect((await decide(student.client, id as string, "approved")).error?.message).toContain("not_allowed");
    expect((await decide(teacher.client, id as string, "approved")).error?.message).toContain("not_allowed");
  });

  test("approval makes the account a teacher at that school", async () => {
    const applicant = await user("approve");
    const admin = await user("approve-admin", "ministry_admin");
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
    const admin = await user("reason-admin", "ministry_admin");
    const { data: id } = await apply(applicant.client);
    expect((await decide(admin.client, id as string, "rejected", "")).error?.message).toContain("reason_required");
    expect((await decide(admin.client, id as string, "needs_info", "   ")).error?.message).toContain("reason_required");
    expect((await decide(admin.client, id as string, "pending")).error?.message).toContain("invalid_input");
  });

  test("resubmit after needs_info returns to pending and clears the reason", async () => {
    const applicant = await user("resubmit");
    const admin = await user("resubmit-admin", "ministry_admin");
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
    const admin1 = await user("race-a1", "ministry_admin");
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

  test("teacher cannot submit an application", async () => {
    const { teacher } = await approvedTeacher("teacher-apply");
    const { error } = await apply(teacher.client);
    expect(error?.message).toContain("not_allowed");
  });
});
